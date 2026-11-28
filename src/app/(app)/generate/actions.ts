'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { refresh } from 'next/cache'
import { z } from 'zod'
import { requireOwner } from '@/lib/auth'
import { isR2Configured } from '@/lib/env'
import { getDriver } from '@/lib/connectors/drivers'
import { getResolvedConnector } from '@/lib/connectors/repo'
import { getCharacterRefs } from '@/lib/characters/repo'
import { assetKey, isKeyFor, thumbKeyFor } from '@/lib/generation/keys'
import { runImageJob } from '@/lib/generation/run'
import { IMAGE_SIZES, MAX_FILES_PER_UPLOAD, MAX_UPLOAD_BYTES, UPLOAD_MIME_TYPES } from '@/lib/generation/types'
import { deleteObjects, headObjectSize, presignUpload } from '@/lib/storage/r2'

export type CreateJobState = { error?: string; fieldErrors?: Record<string, string[]> }

const createSchema = z.object({
  connectorId: z.uuid('请选择连接器'),
  characterId: z.uuid().optional(),
  prompt: z.string().trim().min(1, '提示词不能为空').max(8000),
  templateId: z.uuid().optional(),
  templateVersion: z.coerce.number().int().positive().optional(),
  variables: z.record(z.string(), z.string().max(500)),
  model: z.string().trim().max(100).optional(),
  size: z.enum(IMAGE_SIZES).optional(),
  n: z.coerce.number().int().min(1).max(4),
})

function parseJson(value: FormDataEntryValue | null) {
  try {
    return JSON.parse(String(value ?? '{}'))
  } catch {
    return null
  }
}

export async function createImageJob(_prev: CreateJobState, formData: FormData): Promise<CreateJobState> {
  const { supabase } = await requireOwner()
  if (!isR2Configured()) return { error: 'R2 还没配置，图片无处保存。请先在 .env.local 填写 R2 相关变量' }

  const parsed = createSchema.safeParse({
    connectorId: formData.get('connectorId'),
    characterId: formData.get('characterId') || undefined,
    prompt: formData.get('prompt'),
    templateId: formData.get('templateId') || undefined,
    templateVersion: formData.get('templateVersion') || undefined,
    variables: parseJson(formData.get('variables')),
    model: formData.get('model') || undefined,
    size: formData.get('size') || undefined,
    n: formData.get('n') || 1,
  })
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors }
  const v = parsed.data

  const connector = await getResolvedConnector(v.connectorId)
  if (!connector || !connector.enabled) return { fieldErrors: { connectorId: ['连接器不存在或已停用'] } }
  if (!connector.capabilities.includes('image')) return { fieldErrors: { connectorId: ['该连接器没有开启图片能力'] } }

  const driver = getDriver(connector.driver)
  const isApi = Boolean(driver.generateImage)
  if (isApi && !(v.model ?? connector.models.image)) {
    return { fieldErrors: { model: ['请填写图片模型，或在连接器里设置默认图片模型'] } }
  }

  // 选了人物且有参考照：走参考图生图，提示词前面拼上固定外貌描述
  const character = v.characterId ? await getCharacterRefs(v.characterId) : null
  if (v.characterId && !character) return { fieldErrors: { characterId: ['人物不存在'] } }
  const references = character?.images ?? []
  const usesReferences = isApi && references.length > 0
  if (usesReferences && !driver.editImage) {
    return {
      fieldErrors: {
        characterId: [`连接器「${connector.name}」不支持带参考图的改图接口，「${character!.name}」换一个连接器`],
      },
    }
  }

  const prompt = character?.description ? `${character.description.trim()}。${v.prompt}` : v.prompt
  const params = isApi
    ? {
        model: v.model ?? connector.models.image,
        ...(v.size && { size: v.size }),
        n: v.n,
      }
    : {}

  const { data: job, error } = await supabase
    .from('generation_jobs')
    .insert({
      type: 'image',
      connector_id: connector.id,
      connector_name: connector.name,
      driver: connector.driver,
      character_id: character?.id ?? null,
      template_id: v.templateId ?? null,
      template_version: v.templateVersion ?? null,
      prompt,
      variables: v.variables,
      params,
      status: isApi ? 'running' : 'awaiting_upload',
    })
    .select('id')
    .single()
  if (error) return { error: `创建任务失败：${error.message}` }

  // API 出图耗时长，响应先返回，生成放到 after() 里跑；页面轮询任务状态
  if (isApi) after(() => runImageJob(supabase, job.id, connector, prompt, params, references))

  redirect(`/generate/${job.id}`)
}

export async function retryJob(jobId: string) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(jobId)
  const { data: job, error } = await supabase
    .from('generation_jobs')
    .select('connector_id, character_id, prompt, params, status')
    .eq('id', id)
    .single()
  if (error) throw new Error(`读取任务失败：${error.message}`)
  if (job.status !== 'failed') return

  const connector = job.connector_id ? await getResolvedConnector(job.connector_id) : null
  if (!connector) throw new Error('原连接器已被删除，请新建任务')

  // 人物可能被删了，或者参考照被替换过：按当前参考照重跑
  const references = job.character_id ? ((await getCharacterRefs(job.character_id))?.images ?? []) : []

  await supabase.from('generation_jobs').update({ status: 'running', error: null }).eq('id', id)
  after(() => runImageJob(supabase, id, connector, job.prompt, job.params, references))
  refresh()
}

/** 删任务和它的图片。数据库删成功后再删 R2 文件；文件删失败只会留下孤儿文件，不会留下指向空文件的记录 */
async function removeJobs(supabase: Awaited<ReturnType<typeof requireOwner>>['supabase'], ids: string[]) {
  const { data: assets } = await supabase.from('assets').select('r2_key, thumb_key').in('job_id', ids)
  const { error } = await supabase.from('generation_jobs').delete().in('id', ids)
  if (error) throw new Error(`删除失败：${error.message}`)
  await deleteObjects((assets ?? []).flatMap((a) => [a.r2_key, a.thumb_key].filter(Boolean) as string[])).catch(() => {})
}

export async function deleteJob(jobId: string) {
  const { supabase } = await requireOwner()
  await removeJobs(supabase, [z.uuid().parse(jobId)])
  redirect('/generate')
}

/** 生成记录列表里删除：可以一次删多条，删完留在列表页 */
export async function deleteJobs(jobIds: string[]) {
  const { supabase } = await requireOwner()
  const ids = z.array(z.uuid()).min(1).max(100).parse(jobIds)
  await removeJobs(supabase, ids)
  refresh()
}

export async function deleteAsset(assetId: string) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(assetId)
  const { data, error } = await supabase.from('assets').delete().eq('id', id).select('r2_key, thumb_key, job_id').single()
  if (error) throw new Error(`删除失败：${error.message}`)
  await deleteObjects([data.r2_key, data.thumb_key].filter(Boolean) as string[]).catch(() => {})
  if (data.job_id) await syncUploadJobStatus(supabase, data.job_id)
  refresh()
}

/* ---------- 手动连接器：浏览器直传 R2 ---------- */

const uploadFileSchema = z.object({
  name: z.string().max(255),
  type: z.enum(UPLOAD_MIME_TYPES, '只支持 PNG、JPEG、WebP'),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES, '单张图片不能超过 20MB'),
})

export type UploadTicket = {
  assetId: string
  key: string
  url: string
  contentType: string
  /** 缩略图上传地址，大小在浏览器压缩后才知道，所以不签 Content-Length */
  thumbUrl: string
}

const MAX_THUMB_BYTES = 512 * 1024

/** 第一步：为每个文件签发上传地址 */
export async function requestUploads(
  jobId: string,
  files: z.input<typeof uploadFileSchema>[],
): Promise<{ tickets?: UploadTicket[]; error?: string }> {
  const { supabase } = await requireOwner()
  if (!isR2Configured()) return { error: 'R2 还没配置' }

  const id = z.uuid().parse(jobId)
  const parsed = z.array(uploadFileSchema).min(1).max(MAX_FILES_PER_UPLOAD, `一次最多 ${MAX_FILES_PER_UPLOAD} 张`).safeParse(files)
  if (!parsed.success) return { error: parsed.error.issues[0].message }

  const { data: job } = await supabase.from('generation_jobs').select('id').eq('id', id).maybeSingle()
  if (!job) return { error: '任务不存在' }

  const tickets = await Promise.all(
    parsed.data.map(async (f) => {
      const assetId = crypto.randomUUID()
      const key = assetKey(id, assetId, f.type)
      const [url, thumbUrl] = await Promise.all([
        presignUpload(key, f.type, f.size),
        presignUpload(thumbKeyFor(key), 'image/jpeg'),
      ])
      return { assetId, key, url, contentType: f.type, thumbUrl }
    }),
  )
  return { tickets }
}

const completedSchema = z.object({
  assetId: z.uuid(),
  key: z.string(),
  type: z.enum(UPLOAD_MIME_TYPES),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  hasThumb: z.boolean(),
})

/** 第二步：浏览器上传完成后登记素材。以 R2 里的实际大小为准，并确认 key 属于这个任务 */
export async function completeUploads(jobId: string, uploads: z.input<typeof completedSchema>[]) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(jobId)
  const items = z.array(completedSchema).max(MAX_FILES_PER_UPLOAD).parse(uploads)

  const rows = []
  for (const u of items) {
    if (!isKeyFor(u.key, id, u.assetId, u.type)) throw new Error('上传凭证无效')
    const [size, thumbSize] = await Promise.all([
      headObjectSize(u.key),
      u.hasThumb ? headObjectSize(thumbKeyFor(u.key)) : null,
    ])
    if (size === null) continue // 上传没成功，跳过
    // 缩略图签名没限大小，超限就丢掉，列表退回用原图
    const thumbOk = thumbSize !== null && thumbSize <= MAX_THUMB_BYTES
    if (thumbSize !== null && !thumbOk) await deleteObjects([thumbKeyFor(u.key)]).catch(() => {})
    rows.push({
      id: u.assetId,
      job_id: id,
      type: 'image',
      source: 'upload',
      r2_key: u.key,
      thumb_key: thumbOk ? thumbKeyFor(u.key) : null,
      mime_type: u.type,
      size_bytes: size,
      width: u.width,
      height: u.height,
    })
  }

  if (rows.length) {
    const { error } = await supabase.from('assets').insert(rows)
    if (error) {
      await deleteObjects(rows.flatMap((r) => [r.r2_key, r.thumb_key].filter(Boolean) as string[])).catch(() => {})
      throw new Error(`保存失败：${error.message}`)
    }
  }
  await syncUploadJobStatus(supabase, id)
  refresh()
  return { saved: rows.length }
}

/** 手动任务：有图就是已完成，图全删了回到待上传 */
async function syncUploadJobStatus(supabase: Awaited<ReturnType<typeof requireOwner>>['supabase'], jobId: string) {
  const { data: job } = await supabase.from('generation_jobs').select('driver, status').eq('id', jobId).single()
  if (!job || job.driver !== 'manual') return
  const { count } = await supabase.from('assets').select('id', { count: 'exact', head: true }).eq('job_id', jobId)
  const hasAssets = (count ?? 0) > 0
  await supabase
    .from('generation_jobs')
    .update(
      hasAssets
        ? { status: 'succeeded', completed_at: new Date().toISOString() }
        : { status: 'awaiting_upload', completed_at: null },
    )
    .eq('id', jobId)
}
