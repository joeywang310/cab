export type CharacterImage = {
  id: string
  characterId: string
  mimeType: string
  sizeBytes: number
  width: number | null
  height: number | null
  /** 这张参考照的角度，例如「正脸」「半身」 */
  note: string
  createdAt: string
  url: string
  thumbUrl: string
}

export type Character = {
  id: string
  name: string
  /** 固定外貌描述，每次生成拼在提示词前面 */
  description: string
  tags: string[]
  createdAt: string
  updatedAt: string
  images: CharacterImage[]
}

export const MAX_REFERENCE_IMAGES = 6
