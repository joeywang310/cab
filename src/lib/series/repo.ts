import 'server-only'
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
  params: Job['params']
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
    params: Job['params']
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
    .select(`id, title, shots, created_at, ${PUBLISH_COLUMNS}, character:characters(name),
      jobs:generation_jobs(status, shot_index, assets(r2_key, thumb_key, created_at))`)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error

  const rows = data as unknown as (PublishRow & {
    id: string
    title: string
    shots: Shot[]
    created_at: string
    character: { name: string } | null
    jobs: { status: Job['status']; shot_index: number | null; assets: { r2_key: string; thumb_key: string | null; created_at: string }[] }[]
  })[]

  return Promise.all(
    rows.map(async (r) => {
      const done = new Set(r.jobs.filter((j) => j.assets.length && j.shot_index != null).map((j) => j.shot_index))
      // 封面取第 1 个分镜最早的一张图，没有就取任意一张
      const first =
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

export type ZipSource = {
  title: string
  /** 每个分镜取最新一次成功的结果 */
  entries: { shotIndex: number; r2Key: string; mimeType: string }[]
}

/** 打包下载用：拿到每个分镜最新一张图在 R2 里的 key，不签名 */
export async function getSeriesZipSource(id: string): Promise<ZipSource | null> {
  const { supabase } = await requireOwner()
  const { data: series, error } = await supabase
    .from('series_shoots')
    .select('id, title, shots, jobs:generation_jobs(shot_index, created_at, assets(r2_key, mime_type, created_at))')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!series) return null

  const row = series as unknown as {
    title: string
    shots: Shot[]
    jobs: { shot_index: number | null; created_at: string; assets: { r2_key: string; mime_type: string; created_at: string }[] }[]
  }

  // 同一个分镜可能重新生成过多次，取最新那个有图的任务
  const latest = new Map<number, { createdAt: string; key: string; mimeType: string }>()
  for (const job of row.jobs) {
    if (job.shot_index == null || !job.assets.length) continue
    const prev = latest.get(job.shot_index)
    if (prev && prev.createdAt >= job.created_at) continue
    const asset = [...job.assets].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]
    latest.set(job.shot_index, { createdAt: job.created_at, key: asset.r2_key, mimeType: asset.mime_type })
  }

  return {
    title: row.title,
    entries: [...latest.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([shotIndex, v]) => ({ shotIndex, r2Key: v.key, mimeType: v.mimeType })),
  }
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
