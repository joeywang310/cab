'use client'

import { useEffect, useRef, useState } from 'react'
import { FileDrop } from '@/components/file-drop'
import { usePreview } from '@/components/image-preview'
import type { Connector } from '@/lib/connectors/types'
import { UPLOAD_MIME_TYPES } from '@/lib/generation/types'
import { blobToDataUrl, downscale } from '@/lib/image-client'
import type { ThemeFromImage } from '@/lib/series/plan'
import { describeSeriesImage } from './actions'

/**
 * 从一张参考照开始拍套图：识图拆出本组设定和第 1 张分镜。
 * 拆完交给 onResult，由表单决定填到哪里、要不要接着规划分镜。
 */
export function ReferencePanel({
  visionConnectors,
  onBusy,
  onResult,
  busy,
}: {
  visionConnectors: Connector[]
  onBusy: (busy: boolean) => void
  onResult: (result: ThemeFromImage) => void
  /** 规划分镜进行中，期间不允许换图 */
  busy: boolean
}) {
  const preview = usePreview()
  const [connectorId, setConnectorId] = useState(visionConnectors[0]?.id ?? '')
  const [image, setImage] = useState<{ url: string; dataUrl: string } | null>(null)
  const [describing, setDescribing] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // 换图或卸载时释放本地预览地址
  useEffect(() => {
    return () => {
      if (image) URL.revokeObjectURL(image.url)
    }
  }, [image])

  async function describe(dataUrl: string) {
    if (!connectorId) return setError('先选一个识图连接器')
    setError('')
    onBusy(true)
    setDescribing(true)
    try {
      const res = await describeSeriesImage({ connectorId, image: dataUrl })
      if (res.error) setError(res.error)
      else if (res.result) await onResult(res.result)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusy(false)
      setDescribing(false)
    }
  }

  async function pick(file: File | undefined) {
    if (!file) return
    if (!(UPLOAD_MIME_TYPES as readonly string[]).includes(file.type)) {
      return setError('只支持 PNG、JPEG、WebP')
    }
    setError('')
    onBusy(true)
    setDescribing(true)
    try {
      // 识图不需要原图，压到 1280px，请求体能控制在 Server Action 的 1MB 以内
      const small = await downscale(file, 1280, 0.85)
      const dataUrl = await blobToDataUrl(small)
      setImage({ url: URL.createObjectURL(file), dataUrl })
      await describe(dataUrl)
    } catch (e) {
      setError(`读取图片失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      onBusy(false)
      setDescribing(false)
    }
  }

  if (!visionConnectors.length) {
    return (
      <div className="card p-4 text-sm text-neutral-500">
        想从参考照开始拍套图，需要一个开启「识图」能力的连接器，先到「AI 连接器」里配一个。
      </div>
    )
  }

  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
        <h2 className="shrink-0 text-sm font-medium">从参考照开始（可选）</h2>
        <span className="text-xs text-neutral-500">
          上传一张喜欢的照片，AI 拆出服装、场景、光线和风格，确认设定后再规划分镜
        </span>
      </div>

      <div className="flex gap-4">
        <div className="relative w-28 shrink-0 sm:w-36">
          {image ? (
            <button
              type="button"
              className="block aspect-[3/4] w-full cursor-zoom-in overflow-hidden rounded-md border border-neutral-200"
              onClick={() => preview([{ url: image.url, caption: '参考照' }])}
              title="点击放大"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt="参考照" className="h-full w-full object-cover" />
            </button>
          ) : (
            <FileDrop
              disabled={describing || busy}
              onFiles={([f]) => pick(f)}
              className="flex aspect-[3/4] w-full items-center justify-center text-center text-xs"
            >
              <span className="px-2">点击、拖入或粘贴一张照片</span>
            </FileDrop>
          )}
          {describing && (
            <span className="absolute inset-0 flex items-center justify-center rounded-md bg-white/80 text-xs text-neutral-700">
              识图中…
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <label className="text-xs text-neutral-600">
            识图连接器
            <select
              className="input mt-1"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
              disabled={describing}
            >
              {visionConnectors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}（{c.models.vision ?? '未设置模型'}）
                </option>
              ))}
            </select>
          </label>

          <ol className="list-decimal pl-4 text-xs leading-relaxed text-neutral-500">
            <li>识图后自动填好「套图名称」和「本组设定」</li>
            <li>提取照片的动作作为首个分镜，不会把照片原图作为成片</li>
            <li>想保持同一张脸，在上面选一个有参考照的人物；不选的话只按文字描述出图</li>
          </ol>

          <div className="mt-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn"
              disabled={describing || busy}
              onClick={() => inputRef.current?.click()}
            >
              {image ? '换一张' : '选择照片'}
            </button>
            {image && (
              <button
                type="button"
                className="btn"
                disabled={describing || busy}
                onClick={() => describe(image.dataUrl)}
              >
                重新识图
              </button>
            )}
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={UPLOAD_MIME_TYPES.join(',')}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
