/** 人物参考照的对象 key，纯函数 */

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export function imageExtension(mimeType: string) {
  return EXT[mimeType] ?? 'bin'
}

/** characters/<characterId>/<imageId>.jpg */
export function characterImageKey(characterId: string, imageId: string, mimeType: string) {
  return `characters/${characterId}/${imageId}.${imageExtension(mimeType)}`
}

export function characterThumbKey(key: string) {
  return key.replace(/\.\w+$/, '_thumb.jpg')
}

/** 确认 key 是为这个人物、这张参考照签发的，防止登记任意对象 */
export function isCharacterImageKey(key: string, characterId: string, imageId: string, mimeType: string) {
  return key === characterImageKey(characterId, imageId, mimeType)
}
