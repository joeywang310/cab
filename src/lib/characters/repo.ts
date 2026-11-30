import 'server-only'
import { requireOwner } from '@/lib/auth'
import { presignRead } from '@/lib/storage/r2'
import { sortReferenceImages, type Character, type CharacterImage } from './types'

const IMAGE_COLUMNS =
  'id, character_id, r2_key, thumb_key, mime_type, size_bytes, width, height, note, is_primary, included, created_at'

type ImageRow = {
  id: string
  character_id: string
  r2_key: string
  thumb_key: string | null
  mime_type: string
  size_bytes: number
  width: number | null
  height: number | null
  note: string
  is_primary: boolean | null
  included: boolean | null
  created_at: string
}

type Row = {
  id: string
  name: string
  description: string
  tags: string[]
  created_at: string
  updated_at: string
  character_images: ImageRow[]
}

async function toImage(row: ImageRow): Promise<CharacterImage> {
  // 参考照每页都需要，签名到小时，同一小时内地址不变
  const [url, thumbUrl] = await Promise.all([
    presignRead(row.r2_key),
    presignRead(row.thumb_key ?? row.r2_key),
  ])
  return {
    id: row.id,
    characterId: row.character_id,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    note: row.note,
    isPrimary: row.is_primary ?? false,
    included: row.included ?? true,
    createdAt: row.created_at,
    url,
    thumbUrl,
  }
}

async function toCharacter(row: Row): Promise<Character> {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    tags: row.tags ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    images: sortReferenceImages(await Promise.all((row.character_images ?? []).map(toImage))),
  }
}

export async function listCharacters(): Promise<Character[]> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('characters')
    .select(`id, name, description, tags, created_at, updated_at, character_images(${IMAGE_COLUMNS})`)
    .order('updated_at', { ascending: false })
  if (error) throw error
  return Promise.all((data as unknown as Row[]).map(toCharacter))
}

export async function getCharacter(id: string): Promise<Character | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('characters')
    .select(`id, name, description, tags, created_at, updated_at, character_images(${IMAGE_COLUMNS})`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? toCharacter(data as unknown as Row) : null
}

/** 生成任务用：人物名、外貌描述和参考照的 key，不需要签名地址 */
export type CharacterRefs = {
  id: string
  name: string
  description: string
  images: { key: string; mimeType: string }[]
}

export async function getCharacterRefs(id: string): Promise<CharacterRefs | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('characters')
    .select('id, name, description, character_images(r2_key, mime_type, is_primary, included, created_at)')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const row = data as unknown as {
    id: string
    name: string
    description: string
    character_images: {
      r2_key: string
      mime_type: string
      is_primary: boolean | null
      included: boolean | null
      created_at: string
    }[]
  }
  // 只发勾选了的参考照，主参考照放第一个
  const images = sortReferenceImages(
    row.character_images
      .filter((r) => r.included ?? true)
      .map((r) => ({ key: r.r2_key, mimeType: r.mime_type, isPrimary: r.is_primary ?? false, createdAt: r.created_at })),
  )
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    images: images.map((r) => ({ key: r.key, mimeType: r.mimeType })),
  }
}

/** 这个人物最近生成的图，用来挑一张收进参考照 */
export async function listCharacterRecentImages(characterId: string, limit = 12) {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('assets')
    .select('id, r2_key, thumb_key, created_at, job:generation_jobs!inner(character_id)')
    .eq('job.character_id', characterId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  const rows = data as unknown as { id: string; r2_key: string; thumb_key: string | null; created_at: string }[]
  return Promise.all(
    rows.map(async (r) => ({
      assetId: r.id,
      thumbUrl: await presignRead(r.thumb_key ?? r.r2_key),
      createdAt: r.created_at,
    })),
  )
}
