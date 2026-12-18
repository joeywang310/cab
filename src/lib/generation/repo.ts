import 'server-only'
import { requireOwner } from '@/lib/auth'
import { presignRead } from '@/lib/storage/r2'
import { extensionFor } from './keys'
import { RUNNING_TIMEOUT_MS, SERIES_TIMEOUT_MS, type Asset, type GalleryItem, type Job } from './types'

export type AssetRow = {
  id: string
  job_id: string | null
  type: Asset['type']
  source: Asset['source']
  r2_key: string
  thumb_key: string | null
  mime_type: string
  size_bytes: number
  width: number | null
  height: number | null
  created_at: string
}

export async function toAsset(row: AssetRow, index: number): Promise<Asset> {
  const name = `${row.job_id?.slice(0, 8) ?? 'asset'}-${index + 1}.${extensionFor(row.mime_type)}`
  const [url, downloadUrl, thumbUrl] = await Promise.all([
    presignRead(row.r2_key),
    presignRead(row.r2_key, name),
    row.thumb_key ? presignRead(row.thumb_key) : null,
  ])
  return {
    id: row.id,
    jobId: row.job_id,
    type: row.type,
    source: row.source,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    url,
    thumbUrl: thumbUrl ?? url,
    downloadUrl,
  }
}

const JOB_COLUMNS = `id, connector_id, connector_name, driver, template_id, template_version, series_id, prompt, variables,
  params, status, error, created_at, completed_at,
  connector:ai_connectors(config),
  assets(id, job_id, type, source, r2_key, thumb_key, mime_type, size_bytes, width, height, created_at)`

type JobRow = {
  id: string
  connector_id: string | null
  connector_name: string
  driver: string
  template_id: string | null
  template_version: number | null
  series_id: string | null
  prompt: string
  variables: Record<string, string>
  params: Job['params']
  status: Job['status']
  error: string | null
  created_at: string
  completed_at: string | null
  connector: { config: { website?: string } } | null
  assets: AssetRow[]
}

async function toJob(row: JobRow): Promise<Job> {
  const sorted = [...row.assets].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return {
    id: row.id,
    connectorId: row.connector_id,
    connectorName: row.connector_name,
    driver: row.driver,
    connectorWebsite: row.connector?.config?.website ?? null,
    templateId: row.template_id,
    templateVersion: row.template_version,
    seriesId: row.series_id,
    prompt: row.prompt,
    variables: row.variables ?? {},
    params: row.params ?? {},
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    assets: await Promise.all(sorted.map(toAsset)),
  }
}

/**
 * after() 里的生成如果被平台中途回收，任务会一直停在 running。
 * 读取时把超时的任务标记为失败，用户可以重试。
 */
export async function expireStaleJobs(supabase: Awaited<ReturnType<typeof requireOwner>>['supabase']) {
  const now = Date.now()
  await Promise.all([
    // 单张生成：6 分钟
    supabase
      .from('generation_jobs')
      .update({ status: 'failed', error: '生成超时（超过 6 分钟没有结果），可以重试' })
      .eq('status', 'running')
      .is('series_id', null)
      .lt('updated_at', new Date(now - RUNNING_TIMEOUT_MS).toISOString()),
    // 套图：20 分钟
    supabase
      .from('generation_jobs')
      .update({ status: 'failed', error: '生成超时（超过 20 分钟没有结果），可以重新生成' })
      .eq('status', 'running')
      .not('series_id', 'is', null)
      .lt('updated_at', new Date(now - SERIES_TIMEOUT_MS).toISOString()),
  ])
}

export async function listJobs(limit = 30): Promise<Job[]> {
  const { supabase } = await requireOwner()
  await expireStaleJobs(supabase)
  const { data, error } = await supabase
    .from('generation_jobs')
    .select(JOB_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return Promise.all((data as unknown as JobRow[]).map(toJob))
}

export async function getJob(id: string): Promise<Job | null> {
  const { supabase } = await requireOwner()
  await expireStaleJobs(supabase)
  const { data, error } = await supabase.from('generation_jobs').select(JOB_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? toJob(data as unknown as JobRow) : null
}

type GalleryRow = {
  series: { title: string } | null
  shot_index: number | null
  id: string
  template_id: string | null
  prompt: string
  params: Job['params']
  connector_name: string
  created_at: string
  template: { name: string; tags: string[] } | null
  character: { name: string } | null
  assets: AssetRow[]
}

function titleOf(row: GalleryRow) {
  if (row.series?.title) return row.series.title + (row.shot_index ? ` · 分镜 ${row.shot_index}` : '')
  if (row.template?.name) return row.template.name
  const firstLine = row.prompt.split(/[\n，,。.]/)[0].trim()
  return firstLine.length > 24 ? `${firstLine.slice(0, 24)}…` : firstLine
}

/**
 * 图库：有图的任务，最新的在前。
 * 按标签筛选时用 !inner 只保留模版带这个标签的任务。
 */
export async function listGallery(filter: { q?: string; tag?: string } = {}, limit = 100): Promise<GalleryItem[]> {
  const { supabase } = await requireOwner()
  const templateJoin = filter.tag ? 'template:prompt_templates!inner(name, tags)' : 'template:prompt_templates(name, tags)'
  let query = supabase
    .from('generation_jobs')
    .select(`id, template_id, prompt, params, connector_name, created_at, ${templateJoin}, shot_index, series:series_shoots(title),
      character:characters(name),
      assets!inner(id, job_id, type, source, r2_key, thumb_key, mime_type, size_bytes, width, height, created_at)`)
    .order('created_at', { ascending: false })
    .limit(limit)

  // 去掉 LIKE 通配符，按字面搜索
  const q = filter.q?.replace(/[%_\\]/g, ' ').trim()
  if (q) query = query.ilike('prompt', `%${q}%`)
  if (filter.tag) query = query.contains('template.tags', [filter.tag])

  const { data, error } = await query
  if (error) throw error
  return Promise.all(
    (data as unknown as GalleryRow[]).map(async (row) => ({
      jobId: row.id,
      title: titleOf(row),
      shotIndex: row.shot_index,
      prompt: row.prompt,
      tags: row.template?.tags ?? [],
      templateId: row.template_id,
      connectorName: row.connector_name,
      characterName: row.character?.name ?? null,
      model: row.params?.model ?? null,
      createdAt: row.created_at,
      assets: await Promise.all(
        [...row.assets].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toAsset),
      ),
    })),
  )
}

/** 图库里出现过的标签，用来做筛选栏 */
export async function listGalleryTags(): Promise<string[]> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('generation_jobs')
    .select('template:prompt_templates!inner(tags), assets!inner(id)')
    .limit(1000)
  if (error) throw error
  const rows = data as unknown as { template: { tags: string[] } | null }[]
  return [...new Set(rows.flatMap((r) => r.template?.tags ?? []))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

/** 「用此提示词生图」：取某次任务的提示词，带到新建生成页 */
export async function getJobPrompt(id: string): Promise<string | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase.from('generation_jobs').select('prompt').eq('id', id).maybeSingle()
  if (error) throw error
  return (data as { prompt: string } | null)?.prompt ?? null
}
