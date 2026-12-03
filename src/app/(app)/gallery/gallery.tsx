'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { formatTime } from '@/lib/format'
import type { GalleryItem } from '@/lib/generation/types'
import { usePreview } from '@/components/image-preview'
import { MaskedImage } from '@/components/masked-image'
import { CopyButton } from '../templates/copy-button'

/** 瀑布流 + 详情弹窗。弹窗用原生 <dialog>，Esc 关闭和焦点管理由浏览器处理 */
export function Gallery({ items }: { items: GalleryItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const item = openIndex === null ? null : items[openIndex]

  return (
    <>
      <div className="columns-2 gap-4 md:columns-3 xl:columns-4">
        {items.map((it, i) => {
          const cover = it.assets[0]
          return (
            <button
              key={it.jobId}
              type="button"
              onClick={() => setOpenIndex(i)}
              className="card mb-4 block w-full break-inside-avoid overflow-hidden text-left transition hover:shadow-md"
            >
              <div
                className="relative bg-neutral-100"
                style={{ aspectRatio: cover.width && cover.height ? `${cover.width} / ${cover.height}` : '3 / 4' }}
              >
                <MaskedImage src={cover.thumbUrl} className="h-full w-full" />
                {it.assets.length > 1 && (
                  <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 text-xs text-white">
                    {it.assets.length} 张
                  </span>
                )}
              </div>
              <div className="px-3 py-2.5">
                <p className="truncate text-sm font-medium">{it.title}</p>
                <p className="mt-0.5 truncate text-xs text-neutral-400">
                  {[it.characterName, it.tags.length ? it.tags.join(' · ') : it.connectorName]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </button>
          )
        })}
      </div>

      {item && (
        <DetailDialog
          key={item.jobId}
          item={item}
          onClose={() => setOpenIndex(null)}
          onPrev={openIndex! > 0 ? () => setOpenIndex(openIndex! - 1) : undefined}
          onNext={openIndex! < items.length - 1 ? () => setOpenIndex(openIndex! + 1) : undefined}
        />
      )}
    </>
  )
}

function DetailDialog({
  item,
  onClose,
  onPrev,
  onNext,
}: {
  item: GalleryItem
  onClose: () => void
  onPrev?: () => void
  onNext?: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const preview = usePreview()
  const [imageIndex, setImageIndex] = useState(0)
  const asset = item.assets[imageIndex]
  const multi = item.assets.length > 1

  // 左右切换：先在同一任务的图片之间切，到头了再切到相邻任务
  const prev = imageIndex > 0 ? () => setImageIndex(imageIndex - 1) : onPrev
  const next = imageIndex < item.assets.length - 1 ? () => setImageIndex(imageIndex + 1) : onNext

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const generateHref = { pathname: '/generate', query: { from: item.jobId } }

  // 预览层叠在详情弹窗上面；两个都是 <dialog>，后打开的在最上层，Esc 先关预览
  function openPreview() {
    preview(
      item.assets.map((a) => ({ url: a.url, downloadUrl: a.downloadUrl, caption: item.title })),
      imageIndex,
    )
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      // 弹窗打开时焦点在 dialog 内，键盘事件会冒泡到这里
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') prev?.()
        if (e.key === 'ArrowRight') next?.()
      }}
      // 点遮罩关闭：点击落在 dialog 本身（而不是内部内容）时就是点了遮罩
      onClick={(e) => e.target === e.currentTarget && dialogRef.current?.close()}
      className="m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden bg-white p-0 backdrop:bg-black/60 md:m-auto md:h-[min(88vh,860px)] md:w-[min(92vw,1200px)] md:rounded-2xl md:shadow-2xl"
    >
      <div className="grid h-full grid-rows-[minmax(0,55%)_minmax(0,1fr)] md:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] md:grid-rows-1">
        <div className="relative flex min-h-0 items-center justify-center bg-neutral-900">
          <button
            type="button"
            className="flex h-full w-full cursor-zoom-in items-center justify-center"
            title="点击放大查看"
            onClick={() => openPreview()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={asset.url} alt="" className="max-h-full max-w-full object-contain" />
          </button>

          {prev && <NavButton side="left" onClick={prev} />}
          {next && <NavButton side="right" onClick={next} />}

          {multi && (
            <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2 rounded-full bg-black/50 p-1.5">
              {item.assets.map((a, i) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setImageIndex(i)}
                  className={`h-11 w-11 overflow-hidden rounded-full ring-2 ${i === imageIndex ? 'ring-white' : 'ring-transparent opacity-70 hover:opacity-100'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.thumbUrl} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-col">
          <div className="flex items-start gap-3 px-4 pt-4 md:px-6 md:pt-6">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold">{item.title}</h2>
              <p className="mt-1 text-xs text-neutral-500">
                {[item.characterName, item.connectorName, item.model].filter(Boolean).join(' · ')} ·{' '}
                {formatTime(item.createdAt)}
              </p>
              {item.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {item.tags.map((t) => (
                    <span key={t} className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">{t}</span>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="关闭"
              onClick={() => dialogRef.current?.close()}
              className="rounded p-1 text-xl leading-none text-neutral-400 hover:text-neutral-900"
            >
              ×
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 md:px-6 md:py-4">
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-neutral-800">
              {item.prompt}
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-neutral-200 px-4 py-3 md:px-6 md:py-4">
            <Link href={generateHref} className="btn-primary py-2.5">
              用此提示词生图
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton text={item.prompt} label="复制提示词" />
              <a href={asset.downloadUrl} className="btn">下载</a>
              <Link href={`/generate/${item.jobId}`} className="btn">生成记录</Link>
              <button
                type="button"
                className="btn ml-auto"
                title="放大查看，可缩放拖动"
                onClick={() => openPreview()}
              >
                放大查看
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  )
}

function NavButton({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={side === 'left' ? '上一张' : '下一张'}
      onClick={onClick}
      className={`absolute top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-lg text-white hover:bg-black/70 ${side === 'left' ? 'left-4' : 'right-4'}`}
    >
      {side === 'left' ? '‹' : '›'}
    </button>
  )
}
