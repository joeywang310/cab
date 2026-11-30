import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { imageSize } from 'image-size'
import { getDriver } from '@/lib/connectors/drivers'
import type { ResolvedConnector } from '@/lib/connectors/types'
import { deleteObjects, getObjectBytes, putObject } from '@/lib/storage/r2'
import { assetKey } from './keys'
import type { Job } from './types'

/** 人物参考照：R2 里的 key 和类型 */
export type ReferenceImage = { key: string; mimeType: string }

/**
 * 调用 API 连接器出图，存入 R2 并写 assets，最后更新任务状态。
 * 在 after() 里执行，不阻塞页面响应；出错时把原因写进 error 字段。
 * references 非空时走参考图生图，用来保持人物长相一致。
 */
export async function runImageJob(
  supabase: SupabaseClient,
  jobId: string,
  connector: ResolvedConnector,
  prompt: string,
  params: Job['params'],
  references: ReferenceImage[] = [],
  options: { timeoutMs?: number } = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  const uploaded: string[] = []
  try {
    const driver = getDriver(connector.driver)
    if (!driver.generateImage) throw new Error('该连接器不支持 API 出图')

    let images
    if (references.length) {
      if (!driver.editImage) {
        throw new Error(`连接器「${connector.name}」不支持参考图生图，换一个支持 /images/edits 的厂商，或取消人物选择`)
      }
      const refImages = await Promise.all(
        references.map(async (r) => ({ data: await getObjectBytes(r.key), mimeType: r.mimeType })),
      )
      images = await driver.editImage(connector, {
        prompt,
        images: refImages,
        model: params.model,
        size: params.size,
        n: params.n,
        timeoutMs: options.timeoutMs,
      })
    } else {
      images = await driver.generateImage(connector, { prompt, ...params, timeoutMs: options.timeoutMs })
    }

    const rows = await Promise.all(
      images.map(async (img) => {
        const assetId = crypto.randomUUID()
        const key = assetKey(jobId, assetId, img.mimeType)
        await putObject(key, img.data, img.mimeType)
        uploaded.push(key)
        let width: number | null = null
        let height: number | null = null
        try {
          ;({ width, height } = imageSize(img.data))
        } catch {
          // 尺寸只是展示用，读不出不影响保存
        }
        return {
          id: assetId,
          job_id: jobId,
          type: 'image',
          source: 'api',
          r2_key: key,
          mime_type: img.mimeType,
          size_bytes: img.data.byteLength,
          width,
          height,
        }
      }),
    )

    const { error } = await supabase.from('assets').insert(rows)
    if (error) throw new Error(`保存素材记录失败：${error.message}`)

    await supabase
      .from('generation_jobs')
      .update({ status: 'succeeded', error: null, completed_at: new Date().toISOString() })
      .eq('id', jobId)
    return { ok: true }
  } catch (e) {
    // 数据库没写成功时清掉已上传的文件，避免 R2 里留下没有记录的孤儿文件
    await deleteObjects(uploaded).catch(() => {})
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 1000)
    await supabase.from('generation_jobs').update({ status: 'failed', error: message }).eq('id', jobId)
    return { ok: false, error: message }
  }
}
