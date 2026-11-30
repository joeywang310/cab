'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useConfirm } from '@/components/confirm'
import { usePreview, type PreviewImage } from '@/components/image-preview'
import type { Series, ShotCell } from '@/lib/series/repo'
import { deleteSeries, regenerateShot } from '../actions'

/** 套图看板：每个分镜一格，生成中时每 4 秒刷新 */
export function SeriesBoard({ series }: { series: Series }) {
  const router = useRouter()
  const running = series.cells.some((c) => c.jobs[0]?.status === 'running')

  useEffect(() => {
    if (!running) return
    const t = setInterval(() => router.refresh(), 4000)
    return () => clearInterval(t)
  }, [running, router])

  const done = series.cells.filter((c) => c.jobs.some((j) => j.assets.length)).length
  // 预览时左右翻的是整组：每个分镜取最新一张
  const gallery: PreviewImage[] = series.cells.flatMap((c) => {
    const a = c.jobs.find((j) => j.assets.length)?.assets[0]
    return a ? [{ url: a.url, downloadUrl: a.downloadUrl, caption: `${c.index}. ${c.shot}` }] : []
  })

  return (
    <>
      <p className="mb-4 text-sm text-neutral-500">
        {done} / {series.cells.length} 张已出图
        {running && '，生成中，页面会自动刷新…'}
      </p>
      <div className="grid grid-cols-3 gap-4">
        {series.cells.map((cell) => (
          <Cell key={cell.index} seriesId={series.id} cell={cell} gallery={gallery} />
        ))}
      </div>
    </>
  )
}

function Cell({ seriesId, cell, gallery }: { seriesId: string; cell: ShotCell; gallery: PreviewImage[] }) {
  const preview = usePreview()
  // 只看有图的历史结果，可以在这几次之间切换
  const results = cell.jobs.filter((j) => j.assets.length)
  const [pick, setPick] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(cell.shot)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const latest = cell.jobs[0]
  const isRunning = latest?.status === 'running'
  const failed = latest?.status === 'failed'
  const shown = results[Math.min(pick, results.length - 1)]
  const asset = shown?.assets[0]

  function regenerate(shot?: string) {
    setError('')
    startTransition(async () => {
      try {
        await regenerateShot({ seriesId, index: cell.index, shot })
        setEditing(false)
        setPick(0)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="relative aspect-[3/4] bg-neutral-100">
        {asset ? (
          <button
            type="button"
            className="block h-full w-full cursor-zoom-in"
            onClick={() => {
              // 正在看历史结果时只预览这一张；否则在整组里定位到这一格
              const at = gallery.findIndex((g) => g.url === asset.url)
              if (at >= 0) preview(gallery, at)
              else preview([{ url: asset.url, downloadUrl: asset.downloadUrl, caption: `${cell.index}. ${cell.shot}` }])
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={asset.thumbUrl} alt="" className="h-full w-full object-cover" />
          </button>
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-neutral-400">
            {isRunning ? '生成中…' : failed ? '生成失败' : '还没有结果'}
          </div>
        )}

        <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 text-xs text-white">
          {cell.index === 1 ? '1 · 封面' : cell.index}
        </span>
        {isRunning && asset && (
          <span className="absolute top-2 right-2 rounded bg-blue-600 px-1.5 text-xs text-white">重新生成中</span>
        )}
        {results.length > 1 && (
          <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1">
            {results.map((r, i) => (
              <button
                key={r.jobId}
                type="button"
                onClick={() => setPick(i)}
                className={`h-1.5 w-4 rounded-full ${i === pick ? 'bg-white' : 'bg-white/50'}`}
                title={`第 ${results.length - i} 次结果`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        {editing ? (
          <textarea
            rows={3}
            className="input text-xs leading-relaxed"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        ) : (
          <p className="line-clamp-3 text-xs leading-relaxed text-neutral-600" title={cell.shot}>
            {cell.shot}
          </p>
        )}

        {cell.rewrittenFrom && !editing && (
          <p className="text-xs text-amber-700" title={`原分镜：${cell.rewrittenFrom}`}>
            原分镜被内容审核拒绝，已自动改写重试。原句：<span className="text-neutral-500">{cell.rewrittenFrom}</span>
          </p>
        )}
        {failed && latest.error && (
          <p className="line-clamp-3 text-xs break-all text-red-600" title={latest.error}>{latest.error}</p>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="mt-auto flex items-center gap-2 pt-1">
          {editing ? (
            <>
              <button
                type="button"
                className="btn py-1 text-xs"
                disabled={pending || !draft.trim()}
                onClick={() => regenerate(draft)}
              >
                {pending ? '提交中…' : '按新分镜生成'}
              </button>
              <button
                type="button"
                className="text-xs text-neutral-500 hover:underline"
                onClick={() => {
                  setEditing(false)
                  setDraft(cell.shot)
                }}
              >
                取消
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn py-1 text-xs"
                disabled={pending || isRunning}
                onClick={() => regenerate()}
              >
                {pending ? '提交中…' : '重新生成'}
              </button>
              <button type="button" className="text-xs text-neutral-500 hover:underline" onClick={() => setEditing(true)}>
                改分镜
              </button>
              {asset && (
                <a href={asset.downloadUrl} className="ml-auto text-xs text-neutral-500 hover:underline">
                  下载
                </a>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function DeleteSeriesButton({ id, title }: { id: string; title: string }) {
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      className="btn-danger"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: `删除套图「${title}」？`,
          description: '这组生成的所有图片会一起删掉，不能恢复。',
          destructive: true,
        })
        if (ok) startTransition(() => deleteSeries(id))
      }}
    >
      {pending ? '删除中…' : '删除套图'}
    </button>
  )
}
