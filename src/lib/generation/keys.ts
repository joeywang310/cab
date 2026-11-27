/** R2 对象 key 的生成与校验，纯函数 */

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export function extensionFor(mimeType: string) {
  return EXT[mimeType] ?? 'bin'
}

/** images/2026/11/<jobId>/<assetId>.png，按任务归档，删任务时好批量清理 */
export function assetKey(jobId: string, assetId: string, mimeType: string, now = new Date()) {
  const yyyy = now.getUTCFullYear()
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0')
  return `images/${yyyy}/${mm}/${jobId}/${assetId}.${extensionFor(mimeType)}`
}

/** 缩略图和原图放在一起，统一用 JPEG */
export function thumbKeyFor(key: string) {
  return key.replace(/\.\w+$/, '_thumb.jpg')
}

/**
 * 确认 key 是为这个任务、这个素材签发的格式，防止登记别的任务的文件或任意对象。
 * 年月部分不比对，签发和登记可能跨月。
 */
export function isKeyFor(key: string, jobId: string, assetId: string, mimeType: string) {
  return /^images\/\d{4}\/\d{2}\//.test(key) && key.split('/').slice(3).join('/') === `${jobId}/${assetId}.${extensionFor(mimeType)}`
}
