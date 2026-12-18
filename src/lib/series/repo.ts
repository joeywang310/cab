import 'server-only'
import { resolveFinals } from './finals'
import { requireOwner } from '@/lib/auth'
import { expireStaleJobs, toAsset, type AssetRow } from '@/lib/generation/repo'
import type { Asset, Job } from '@/lib/generation/types'
import { presignRead } from '@/lib/storage/r2'
import type { SeriesCaption } from './caption'
import type { Shot } from './plan'

export type ShotJob = {
  jobId: string
  status: Job['status']
  error: string | null
  prompt: string
  createdAt: string
  assets: Asset[]
}

/** 一个分镜格子：分镜文字 + 这个分镜生成过的所有任务（最新的在前） */
export type ShotCell = Shot & { jobs: ShotJob[] }

export type Series = {
  id: string
  title: string
  theme: string
  characterId: string | null
  characterName: string | null
  connectorId: string | null
  connectorName: string | null
  params: Job['params'] & { finalIds?: string[] }
  createdAt: string
  caption: SeriesCaption | null
  publish: PublishRecord
  cells: ShotCell[]
}

/** 发布记录：没发过时 publishedOn 为 null */
export type PublishRecord = {
  publishedOn: string | null
  platform: string
  url: string | null
  likes: number | null
  collects: number | null
  comments: number | null
  statsUpdatedAt: string | null
}

const PUBLISH_COLUMNS = 'published_on, publish_platform, publish_url, likes, collects, comments, stats_updated_at'

type PublishRow = {
  published_on: string | null
  publish_platform: string | null
  publish_url: string | null
  likes: number | null
  collects: number | null
  comments: number | null
  stats_updated_at: string | null
}

function toPublish(r: PublishRow): PublishRecord {
  return {
    publishedOn: r.published_on,
    platform: r.publish_platform ?? '小红书',
    url: r.publish_url,
    likes: r.likes,
    collects: r.collects,
    comments: r.comments,
    statsUpdatedAt: r.stats_updated_at,
  }
}

export type SeriesSummary = {
  id: string
  title: string
  characterName: string | null
  shotCount: number
  doneCount: number
  runningCount: number
  coverUrl: string | null
  createdAt: string
  publish: PublishRecord
}

type JobRow = {
  id: string
  shot_index: number | null
  status: Job['status']
  error: string | null
  prompt: string
  created_at: string
  assets: AssetRow[]
}

export async function getSeries(id: string): Promise<Series | null> {
  const { supabase } = await requireOwner()
  await expireStaleJobs(supabase)
  const { data, error } = await supabase
    .from('series_shoots')
    .select(`id, title, theme, character_id, connector_id, shots, params, created_at, caption, ${PUBLISH_COLUMNS},
      character:characters(name),
      connector:ai_connectors(name),
      jobs:generation_jobs(id, shot_index, status, error, prompt, created_at,
        assets(id, job_id, type, source, r2_key, thumb_key, mime_type, size_bytes, width, height, created_at))`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null

  const row = data as unknown as PublishRow & {
    id: string
    title: string
    theme: string
    character_id: string | null
    connector_id: string | null
    shots: Shot[]
    params: Job['params'] & { finalIds?: string[] }
    created_at: string
    caption: SeriesCaption | null
    character: { name: string } | null
    connector: { name: string } | null
    jobs: JobRow[]
  }

  const jobsByShot = new Map<number, ShotJob[]>()
  const sortedJobs = [...row.jobs].sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const j of sortedJobs) {
    if (j.shot_index == null) continue
    const assets = await Promise.all(
      [...j.assets].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toAsset),
    )
    const list = jobsByShot.get(j.shot_index) ?? []
    list.push({ jobId: j.id, status: j.status, error: j.error, prompt: j.prompt, createdAt: j.created_at, assets })
    jobsByShot.set(j.shot_index, list)
  }

  return {
    id: row.id,
    title: row.title,
    theme: row.theme,
    characterId: row.character_id,
    characterName: row.character?.name ?? null,
    connectorId: row.connector_id,
    connectorName: row.connector?.name ?? null,
    params: row.params ?? {},
    createdAt: row.created_at,
    caption: row.caption ?? null,
    publish: toPublish(row),
    cells: (row.shots ?? []).map((s) => ({ ...s, jobs: jobsByShot.get(s.index) ?? [] })),
  }
}

export async function listSeries(limit = 50): Promise<SeriesSummary[]> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('series_shoots')
    .select(`id, title, params, shots, created_at, ${PUBLISH_COLUMNS}, character:characters(name),
      jobs:generation_jobs(status, shot_index, assets(id, r2_key, thumb_key, created_at))`)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error

  const rows = data as unknown as (PublishRow & {
    id: string
    title: string
    shots: Shot[]
    params: Series['params']
    created_at: string
    character: { name: string } | null
    jobs: { status: Job['status']; shot_index: number | null; assets: { id: string; r2_key: string; thumb_key: string | null; created_at: string }[] }[]
  })[]

  return Promise.all(
    rows.map(async (r) => {
      const done = new Set(r.jobs.filter((j) => j.assets.length && j.shot_index != null).map((j) => j.shot_index))
      const first = resolveFinals(r.jobs, r.shots, r.params.finalIds ?? [])[0] ??
        r.jobs.find((j) => j.shot_index === 1 && j.assets.length)?.assets[0] ??
        r.jobs.find((j) => j.assets.length)?.assets[0]
      return {
        id: r.id,
        title: r.title,
        characterName: r.character?.name ?? null,
        shotCount: r.shots?.length ?? 0,
        doneCount: done.size,
        runningCount: r.jobs.filter((j) => j.status === 'running').length,
        coverUrl: first ? await presignRead(first.thumb_key ?? first.r2_key) : null,
        createdAt: r.created_at,
        publish: toPublish(r),
      }
    }),
  )
}

export type ZipFile = {
  /** 包里的路径，例如「01-封面/01-封面.jpg」 */
  path: string
  r2Key: string
}

export type ZipSource = {
  title: string
  theme: string
  shots: Shot[]
  files: ZipFile[]
  /** 汇总，用来给下载页面一个大致的提示 */
  imageCount: number
  videoCount: number
}

const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

function pad(n: number) {
  return String(n).padStart(2, '0')
}

/** 时间戳当文件名的一部分：20261130-1612，同一分镜的多次结果按时间排开 */
function stamp(iso: string) {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  // 按东八区写，和页面上显示的时间一致
  const t = new Date(d.getTime() + 8 * 3600_000)
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}`
}

/**
 * 打包下载用：套图里所有文件，包括每个分镜重新生成过的历史结果和视频。
 *
 * 目录结构：
 *   01-封面/01-封面.jpg            这个分镜最新的结果，放在最前
 *   01-封面/历史/20261130-161205.jpg   之前生成过的
 *   02/02.jpg
 *   视频/20261130-170001.mp4
 *   本组设定和分镜.txt
 */
export async function getSeriesZipSource(id: string, ids?: string[]): Promise<ZipSource | null> {
  const { supabase } = await requireOwner()
  const { data: series, error } = await supabase
    .from('series_shoots')
    .select(
      `id, title, theme, shots,
       jobs:generation_jobs(id, shot_index, created_at, assets(id, r2_key, mime_type, created_at)),
       videos:video_jobs(id, status, finished_at, created_at, result_video_key, result_cover_key)`,
    )
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!series) return null

  const row = series as unknown as {
    title: string
    theme: string
    shots: Shot[]
    jobs: {
      id: string
      shot_index: number | null
      created_at: string
      assets: { id: string; r2_key: string; mime_type: string; created_at: string }[]
    }[]
    videos: {
      id: string
      status: string
      finished_at: string | null
      created_at: string
      result_video_key: string | null
      result_cover_key: string | null
    }[]
  }

  const files: ZipFile[] = []
  if (ids) {
    const selected = resolveFinals(row.jobs, row.shots, ids)
    if (!ids.length || selected.length !== ids.length) return null
    selected.forEach((asset, i) => files.push({
      path: `${pad(i + 1)}${i ? '' : '-封面'}.${IMAGE_EXT[asset.mime_type] ?? 'png'}`,
      r2Key: asset.r2_key,
    }))
    return { title: row.title + '-成片', theme: row.theme, shots: row.shots, files, imageCount: files.length, videoCount: 0 }
  }
  const used = new Set<string>()
  // 同一秒生成的两张图会撞名，后面加序号
  const unique = (path: string) => {
    if (!used.has(path)) {
      used.add(path)
      return path
    }
    const dot = path.lastIndexOf('.')
    for (let i = 2; ; i++) {
      const next = `${path.slice(0, dot)}-${i}${path.slice(dot)}`
      if (!used.has(next)) {
        used.add(next)
        return next
      }
    }
  }

  // 按分镜分组，每组里最新的在前
  const byShot = new Map<number, { createdAt: string; key: string; mimeType: string }[]>()
  for (const job of row.jobs) {
    if (job.shot_index == null) continue
    const list = byShot.get(job.shot_index) ?? []
    for (const a of job.assets) list.push({ createdAt: a.created_at, key: a.r2_key, mimeType: a.mime_type })
    byShot.set(job.shot_index, list)
  }

  let imageCount = 0
  for (const index of [...byShot.keys()].sort((a, b) => a - b)) {
    const list = byShot.get(index)!.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    if (!list.length) continue
    const label = `${pad(index)}${index === 1 ? '-封面' : ''}`
    list.forEach((img, i) => {
      const ext = IMAGE_EXT[img.mimeType] ?? 'png'
      const path = i === 0 ? `${label}/${label}.${ext}` : `${label}/历史/${stamp(img.createdAt)}.${ext}`
      files.push({ path: unique(path), r2Key: img.key })
      imageCount++
    })
  }

  // 只打包已经完成、真有文件的视频
  let videoCount = 0
  const videos = [...(row.videos ?? [])]
    .filter((v) => v.status === 'done' && v.result_video_key)
    .sort((a, b) => (a.finished_at ?? a.created_at).localeCompare(b.finished_at ?? b.created_at))
  for (const v of videos) {
    const base = `视频/${stamp(v.finished_at ?? v.created_at)}`
    files.push({ path: unique(`${base}.mp4`), r2Key: v.result_video_key! })
    if (v.result_cover_key) files.push({ path: unique(`${base}-封面.jpg`), r2Key: v.result_cover_key })
    videoCount++
  }

  return { title: row.title, theme: row.theme, shots: row.shots ?? [], files, imageCount, videoCount }
}

/** 打包里附带的说明文件：本组设定和分镜，方便以后回看 */
export function seriesReadme(source: Pick<ZipSource, 'title' | 'theme' | 'shots'>) {
  return [
    source.title,
    '',
    '【本组设定】',
    source.theme,
    '',
    '【分镜】',
    ...source.shots.map((s) => `${pad(s.index)}. ${s.shot}`),
    '',
  ].join('\n')
}

/** 「以这套为模板新建」用：只取设定和分镜，不签图片地址 */
export type SeriesTemplate = {
  id: string
  title: string
  theme: string
  characterId: string | null
  connectorId: string | null
  model: string | null
  size: string | null
  shots: Shot[]
}

export async function getSeriesTemplate(id: string): Promise<SeriesTemplate | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('series_shoots')
    .select('id, title, theme, character_id, connector_id, shots, params')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const params = (data.params ?? {}) as Job['params']
  return {
    id: data.id as string,
    title: data.title as string,
    theme: data.theme as string,
    characterId: (data.character_id as string | null) ?? null,
    connectorId: (data.connector_id as string | null) ?? null,
    model: params.model ?? null,
    size: params.size ?? null,
    shots: ((data.shots ?? []) as Shot[]).map((s, i) => ({ index: i + 1, shot: s.shot })),
  }
}
