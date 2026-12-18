export type JobStatus = 'awaiting_upload' | 'running' | 'succeeded' | 'failed'

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  awaiting_upload: '待上传',
  running: '生成中',
  succeeded: '已完成',
  failed: '失败',
}

export type Asset = {
  id: string
  jobId: string | null
  type: 'image' | 'video'
  source: 'api' | 'upload'
  mimeType: string
  sizeBytes: number
  width: number | null
  height: number | null
  createdAt: string
  /** 至少一小时有效的读取地址 */
  url: string
  /** 列表用的缩略图，没有时等于原图 */
  thumbUrl: string
  downloadUrl: string
}

export type Job = {
  id: string
  connectorId: string | null
  connectorName: string
  driver: string
  connectorWebsite: string | null
  templateId: string | null
  templateVersion: number | null
  /** 属于哪组套图；单张生成为 null */
  seriesId: string | null
  prompt: string
  variables: Record<string, string>
  params: { model?: string; size?: string; n?: number }
  status: JobStatus
  error: string | null
  createdAt: string
  completedAt: string | null
  assets: Asset[]
}

export const UPLOAD_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const MAX_FILES_PER_UPLOAD = 9

/** API 任务超过这个时长还在生成中，视为平台已回收函数 */
export const RUNNING_TIMEOUT_MS = 6 * 60_000

/** 套图单张允许等更久：带参考图的改图慢，中转平台排队也慢 */
export const SERIES_TIMEOUT_MS = 20 * 60_000

export const IMAGE_SIZES = [
  '1024x1024',
  '1024x1536',
  '768x1024',
  '1024x1792',
  '1536x1024',
  '1024x768',
] as const

export type ImageSize = (typeof IMAGE_SIZES)[number]

/** 下拉框里显示的名字：写清楚横竖和比例，免得只看数字猜 */
export const IMAGE_SIZE_LABELS: Record<ImageSize, string> = {
  '1024x1024': '方图 1:1（1024×1024）',
  '1024x1536': '竖图 2:3（1024×1536）',
  '768x1024': '竖图 3:4（768×1024）',
  '1024x1792': '竖图 9:16（1024×1792）',
  '1536x1024': '横图 3:2（1536×1024）',
  '1024x768': '横图 4:3（1024×768）',
}

/**
 * 套图默认尺寸。小红书看竖图，留空用「厂商默认」时部分厂商会出方图，
 * 同一组里横竖混在一起。2:3 是 gpt-image 系列原生支持的竖图尺寸，兼容性最好
 */
export const DEFAULT_SERIES_SIZE: ImageSize = '1024x1536'

/** 图库里的一项：一次生成任务和它的所有图片 */
export type GalleryItem = {
  jobId: string
  shotIndex: number | null
  /** 优先显示套图或模版名，单图默认取提示词开头 */
  title: string
  prompt: string
  tags: string[]
  templateId: string | null
  connectorName: string
  characterName: string | null
  model: string | null
  createdAt: string
  assets: Asset[]
}
