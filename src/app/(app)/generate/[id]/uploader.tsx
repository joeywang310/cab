'use client'

import { useRef, useState, useTransition } from 'react'
import { MAX_FILES_PER_UPLOAD, MAX_UPLOAD_BYTES, UPLOAD_MIME_TYPES } from '@/lib/generation/types'
import { downscale, readDimensions } from '@/lib/image-client'
import { completeUploads, requestUploads } from '../actions'

type Item = { name: string; state: 'uploading' | 'done' | 'error'; message?: string }

/** 拖拽或选择图片，签名后浏览器直传 R2，再登记到任务 */
export function Uploader({ jobId }: { jobId: string }) {
  const [items, setItems] = useState<Item[]>([])
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [pending, startTransition] = useTransition()
  const inputRef = useRef<HTMLInputElement>(null)

  function upload(fileList: FileList | File[]) {
    setError('')
    const files = Array.from(fileList)
    const bad = files.find(
      (f) => !(UPLOAD_MIME_TYPES as readonly string[]).includes(f.type) || f.size > MAX_UPLOAD_BYTES,
    )
    if (bad) return setError(`「${bad.name}」不符合要求：只支持 PNG、JPEG、WebP，单张不超过 20MB`)
    if (files.length > MAX_FILES_PER_UPLOAD) return setError(`一次最多 ${MAX_FILES_PER_UPLOAD} 张`)
    if (!files.length) return

    setItems(files.map((f) => ({ name: f.name, state: 'uploading' })))
    startTransition(async () => {
      const res = await requestUploads(
        jobId,
        files.map((f) => ({ name: f.name, type: f.type as (typeof UPLOAD_MIME_TYPES)[number], size: f.size })),
      )
      if (!res.tickets) {
        setItems([])
        return setError(res.error ?? '签发上传地址失败')
      }

      const results = await Promise.all(
        res.tickets.map(async (t, i) => {
          const file = files[i]
          try {
            const put = await fetch(t.url, { method: 'PUT', body: file, headers: { 'Content-Type': t.contentType } })
            if (!put.ok) throw new Error(`HTTP ${put.status}`)
            // 缩略图失败不影响原图
            const hasThumb = await downscale(file, 480, 0.8)
              .then((thumb) => fetch(t.thumbUrl, { method: 'PUT', body: thumb, headers: { 'Content-Type': 'image/jpeg' } }))
              .then((r) => r.ok)
              .catch(() => false)
            setItems((prev) => prev.map((it, j) => (j === i ? { ...it, state: 'done' } : it)))
            return {
              assetId: t.assetId,
              key: t.key,
              type: t.contentType as (typeof UPLOAD_MIME_TYPES)[number],
              hasThumb,
              ...(await readDimensions(file)),
            }
          } catch (e) {
            const message = e instanceof TypeError ? '网络错误，可能是 R2 未配置 CORS' : String(e)
            setItems((prev) => prev.map((it, j) => (j === i ? { ...it, state: 'error', message } : it)))
            return null
          }
        }),
      )

      const ok = results.filter((r) => r !== null)
      if (ok.length) {
        try {
          await completeUploads(jobId, ok)
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
          return
        }
      }
      if (ok.length === files.length) setItems([])
    })
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          upload(e.dataTransfer.files)
        }}
        onPaste={(e) => upload(Array.from(e.clipboardData.files))}
        onClick={() => inputRef.current?.click()}
        tabIndex={0}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-sm outline-none ${
          dragging ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-300 text-neutral-500 hover:border-neutral-400'
        }`}
      >
        <p>{pending ? '上传中…' : '把生成好的图片拖到这里，或点击选择，也可以粘贴'}</p>
        <p className="mt-1 text-xs text-neutral-400">PNG / JPEG / WebP，单张 20MB 以内，一次最多 {MAX_FILES_PER_UPLOAD} 张</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={UPLOAD_MIME_TYPES.join(',')}
          className="hidden"
          onChange={(e) => {
            if (e.target.files) upload(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {items.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs">
          {items.map((it, i) => (
            <li key={i} className={it.state === 'error' ? 'text-red-600' : 'text-neutral-500'}>
              {it.name}：{it.state === 'uploading' ? '上传中' : it.state === 'done' ? '已上传' : `失败（${it.message}）`}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
