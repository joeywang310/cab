'use server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireOwner } from '@/lib/auth'
import { getDriver } from '@/lib/connectors/drivers'
import { getResolvedConnector } from '@/lib/connectors/repo'
import { characterImageKey, characterThumbKey, isCharacterImageKey } from '@/lib/characters/keys'
import { MAX_REFERENCE_IMAGES } from '@/lib/characters/types'
import { MAX_UPLOAD_BYTES, UPLOAD_MIME_TYPES } from '@/lib/generation/types'
import { deleteObjects, getObjectBytes, headObjectSize, presignUpload, putObject } from '@/lib/storage/r2'

export type CharacterFormState = { error?: string; fieldErrors?: Record<string, string[]>; id?: string }
export type CharacterUploadTicket = {
  imageId: string
  key: string
  url: string
  thumbUrl: string
  contentType: string
}

const characterSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, '请填写名称').max(60),
  description: z.string().trim().max(2000),
  tags: z.string().trim().max(200),
})

function parseTags(value: string) {
  return [...new Set(value.split(/[,，\s]+/).map((t) => t.trim()).filter(Boolean))]
}

export async function saveCharacter(_prev: CharacterFormState, formData: FormData): Promise<CharacterFormState> {
  const { supabase } = await requireOwner()
  const parsed = characterSchema.safeParse({
    id: formData.get('id') || undefined,
    name: formData.get('name'),
    description: formData.get('description') ?? '',
    tags: formData.get('tags') ?? '',
  })
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors }
  const v = parsed.data

  const row = { name: v.name, description: v.description, tags: parseTags(v.tags) }

  if (v.id) {
    const { error } = await supabase.from('characters').update(row).eq('id', v.id)
    if (error) return { error: `保存失败：${error.message}` }
    refresh()
    return {}
  }

  const { data, error } = await supabase.from('characters').insert(row).select('id').single()
  if (error) return { error: `保存失败：${error.message}` }
  // 不在这里跳转：页面要先把选好的参考照传上去，再自己跳到人物页
  return { id: data.id as string }
}

export async function deleteCharacter(characterId: string) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(characterId)
  const { data: images } = await supabase.from('character_images').select('r2_key, thumb_key').eq('character_id', id)
  const { error } = await supabase.from('characters').delete().eq('id', id)
  if (error) throw new Error(`删除失败：${error.message}`)
  await deleteObjects((images ?? []).flatMap((i) => [i.r2_key, i.thumb_key].filter(Boolean) as string[])).catch(() => {})
  redirect('/characters')
}

/** 签发参考照直传地址，浏览器直接传 R2，不经过服务端 */
export async function requestCharacterUploads(
  characterId: string,
  files: { name: string; type: string; size: number }[],
): Promise<{ tickets?: CharacterUploadTicket[]; error?: string }> {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(characterId)

  const { count } = await supabase
    .from('character_images')
    .select('id', { count: 'exact', head: true })
    .eq('character_id', id)
  if ((count ?? 0) + files.length > MAX_REFERENCE_IMAGES) {
    return { error: `一个人物最多 ${MAX_REFERENCE_IMAGES} 张参考照，已上传 ${count ?? 0} 张` }
  }
  const bad = files.find(
    (f) => !(UPLOAD_MIME_TYPES as readonly string[]).includes(f.type) || f.size <= 0 || f.size > MAX_UPLOAD_BYTES,
  )
  if (bad) return { error: `「${bad.name}」不符合要求：只支持 PNG、JPEG、WebP，单张不超过 20MB` }

  try {
    const tickets = await Promise.all(
      files.map(async (f) => {
        const imageId = crypto.randomUUID()
        const key = characterImageKey(id, imageId, f.type)
        const thumbKey = characterThumbKey(key)
        const [url, thumbUrl] = await Promise.all([
          presignUpload(key, f.type, f.size),
          presignUpload(thumbKey, 'image/jpeg'),
        ])
        return { imageId, key, url, thumbUrl, contentType: f.type }
      }),
    )
    return { tickets }
  } catch (e) {
    return { error: `签发上传地址失败：${e instanceof Error ? e.message : String(e)}` }
  }
}

const completeSchema = z.array(
  z.object({
    imageId: z.uuid(),
    key: z.string().min(1).max(300),
    type: z.enum(UPLOAD_MIME_TYPES),
    hasThumb: z.boolean(),
    width: z.number().int().positive().nullable().optional(),
    height: z.number().int().positive().nullable().optional(),
  }),
)

/** 上传完成后登记参考照。只接受本人物名下、真实存在的对象 */
export async function completeCharacterUploads(
  characterId: string,
  items: {
    imageId: string
    key: string
    type: string
    hasThumb: boolean
    width?: number | null
    height?: number | null
  }[],
) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(characterId)
  const parsed = completeSchema.parse(items)

  const rows = []
  for (const item of parsed) {
    if (!isCharacterImageKey(item.key, id, item.imageId, item.type)) continue
    const size = await headObjectSize(item.key)
    if (!size) continue
    rows.push({
      id: item.imageId,
      character_id: id,
      r2_key: item.key,
      thumb_key: item.hasThumb ? characterThumbKey(item.key) : null,
      mime_type: item.type,
      size_bytes: size,
      width: item.width ?? null,
      height: item.height ?? null,
    })
  }
  if (!rows.length) throw new Error('没有可登记的上传结果，请检查 R2 CORS 配置')

  const { error } = await supabase.from('character_images').insert(rows)
  if (error) throw new Error(`保存参考照失败：${error.message}`)
  refresh()
}

export async function deleteCharacterImage(imageId: string) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(imageId)
  const { data, error } = await supabase.from('character_images').delete().eq('id', id).select('r2_key, thumb_key').single()
  if (error) throw new Error(`删除失败：${error.message}`)
  await deleteObjects([data.r2_key, data.thumb_key].filter(Boolean) as string[]).catch(() => {})
  refresh()
}

/** 设为主参考照：同一人物只保留一张主图，主图一定会发给模型 */
export async function setPrimaryCharacterImage(imageId: string) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(imageId)
  const { data: image, error } = await supabase.from('character_images').select('character_id').eq('id', id).single()
  if (error) throw new Error(`找不到这张参考照：${error.message}`)

  // 先清掉旧主图，再设新的，避免撞上「每个人物一张主图」的唯一索引
  const { error: clearError } = await supabase
    .from('character_images')
    .update({ is_primary: false })
    .eq('character_id', image.character_id)
    .eq('is_primary', true)
  if (clearError) throw new Error(`设置失败：${clearError.message}`)

  const { error: setError } = await supabase
    .from('character_images')
    .update({ is_primary: true, included: true })
    .eq('id', id)
  if (setError) throw new Error(`设置失败：${setError.message}`)
  refresh()
}

/** 这张参考照生成时发不发给模型。比如带雀斑、角度不对的旧图可以先停用，不用删 */
export async function setCharacterImageIncluded(imageId: string, included: boolean) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(imageId)
  const patch: Record<string, boolean> = { included: z.boolean().parse(included) }
  // 停用主图时一并取消主图，免得「主图」其实没发
  if (!included) patch.is_primary = false
  const { error } = await supabase.from('character_images').update(patch).eq('id', id)
  if (error) throw new Error(`保存失败：${error.message}`)
  refresh()
}

/**
 * 把一张生成结果收进人物参考照：复制到 characters/ 下，
 * 这样删任务不会影响人物，参考照也不依赖任务的清理逻辑。
 */
export async function addAssetAsReference(characterId: string, assetId: string) {
  const { supabase } = await requireOwner()
  const cid = z.uuid().parse(characterId)
  const aid = z.uuid().parse(assetId)

  const { count } = await supabase
    .from('character_images')
    .select('id', { count: 'exact', head: true })
    .eq('character_id', cid)
  if ((count ?? 0) >= MAX_REFERENCE_IMAGES) {
    throw new Error(`一个人物最多 ${MAX_REFERENCE_IMAGES} 张参考照，先删掉几张再加`)
  }

  const { data: asset, error } = await supabase
    .from('assets')
    .select('r2_key, mime_type, width, height')
    .eq('id', aid)
    .single()
  if (error) throw new Error(`找不到这张图：${error.message}`)

  const imageId = crypto.randomUUID()
  const key = characterImageKey(cid, imageId, asset.mime_type)
  const bytes = await getObjectBytes(asset.r2_key)
  await putObject(key, bytes, asset.mime_type)

  const { error: insertError } = await supabase.from('character_images').insert({
    id: imageId,
    character_id: cid,
    r2_key: key,
    mime_type: asset.mime_type,
    size_bytes: bytes.byteLength,
    width: asset.width,
    height: asset.height,
  })
  if (insertError) {
    await deleteObjects([key]).catch(() => {})
    throw new Error(`保存参考照失败：${insertError.message}`)
  }
  refresh()
}

const APPEARANCE_SYSTEM = `你是人物设定师。看这张照片，写一段用于 AI 生图的固定外貌描述。
要求：
- 依次描述：性别与年龄段、脸型与五官（眼睛、鼻子、嘴）、发型与发色、肤色、标志性特征（痣、疤痕、常戴的配饰）
- 只写脸部和头部，不写身材、胸腰臀等身体部位——这类词会让生图模型的内容审核直接拒绝
- 不写服装，不写情绪，不写姿势，不猜测身份或名字
- 用逗号分隔的短语，一句到底，100 字以内，不分段
只输出这段描述本身。`

/** 用识图模型从参考照反推外貌描述，填进人物设定 */
export async function describeCharacterImage(
  connectorId: string,
  image: string,
): Promise<{ text?: string; error?: string }> {
  await requireOwner()
  const connector = await getResolvedConnector(z.uuid().parse(connectorId))
  if (!connector || !connector.enabled) return { error: '连接器不存在或已停用' }
  if (!connector.capabilities.includes('vision')) return { error: '该连接器没有开启识图能力' }

  const driver = getDriver(connector.driver)
  if (!driver.describeImage) return { error: '该连接器不支持识图' }

  try {
    const text = await driver.describeImage(connector, {
      image,
      system: APPEARANCE_SYSTEM,
      instruction: '写这个人的外貌描述，不要分段，不要加解释。',
    })
    const trimmed = text.trim()
    if (!trimmed) return { error: '模型返回了空内容，换一个识图模型试试' }
    return { text: trimmed.slice(0, 2000) }
  } catch (e) {
    return { error: `识图失败：${e instanceof Error ? e.message : String(e)}` }
  }
}
