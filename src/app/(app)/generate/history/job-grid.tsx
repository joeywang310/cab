'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useConfirm } from '@/components/confirm'
import { MaskedImage } from '@/components/masked-image'
import { formatTime } from '@/lib/format'
import { JOB_STATUS_LABELS, type Job } from '@/lib/generation/types'
import { deleteJobs } from '../actions'

/** 生成记录网格：每张卡片右上角能删，进入选择模式后可以批量删 */
export function JobGrid({ jobs }: { jobs: Job[] }) {
  const confirm = useConfirm()
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // 已提交删除的先藏起来，不用等刷新
  const [removed, setRemoved] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const visible = jobs.filter((j) => !removed.has(j.id))

  async function remove(ids: string[]) {
    const imageCount = jobs.filter((j) => ids.includes(j.id)).reduce((n, j) => n + j.assets.length, 0)
    const inSeries = jobs.filter((j) => ids.includes(j.id) && j.seriesId).length
    const ok = await confirm({
      title: ids.length === 1 ? '删除这条生成记录？' : `删除选中的 ${ids.length} 条生成记录？`,
      description: [
        imageCount ? `${imageCount} 张图片会从存储里一起删掉，不能恢复。` : '',
        inSeries ? `其中 ${inSeries} 条属于套图，删掉后对应的分镜格子会变回没有图。` : '',
      ].filter(Boolean),
      destructive: true,
    })
    if (!ok) return

    setError('')
    setRemoved((s) => new Set([...s, ...ids]))
    startTransition(async () => {
      try {
        await deleteJobs(ids)
        setSelected(new Set())
        setSelecting(false)
      } catch (e) {
        // 失败就把卡片放回来
        setRemoved((s) => new Set([...s].filter((id) => !ids.includes(id))))
        setError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (!visible.length) {
    return <div className="card p-10 text-center text-sm text-neutral-500">还没有生成记录</div>
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        {selecting ? (
          <>
            <span className="text-neutral-600">已选 {selected.size} 条</span>
            <button
              type="button"
              className="text-neutral-600 hover:underline"
              onClick={() =>
                setSelected(selected.size === visible.length ? new Set() : new Set(visible.map((j) => j.id)))
              }
            >
              {selected.size === visible.length ? '全不选' : '全选'}
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={pending || selected.size === 0}
              onClick={() => remove([...selected])}
            >
              {pending ? '删除中…' : `删除选中的 ${selected.size} 条`}
            </button>
            <button
              type="button"
              className="text-neutral-500 hover:underline"
              onClick={() => {
                setSelecting(false)
                setSelected(new Set())
              }}
            >
              取消
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setSelecting(true)}>
            批量删除
          </button>
        )}
        {error && <span className="text-red-600">{error}</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {visible.map((job) => {
          const cover = job.assets[0]
          const isSelected = selected.has(job.id)
          const card = (
            <>
              <div className="relative aspect-[3/4] bg-neutral-100">
                {cover ? (
                  <MaskedImage src={cover.thumbUrl} className="h-full w-full" />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-neutral-400">
                    {JOB_STATUS_LABELS[job.status]}
                  </div>
                )}
                {job.assets.length > 1 && (
                  <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 text-xs text-white">
                    {job.assets.length} 张
                  </span>
                )}
                {selecting && (
                  <span
                    className={`absolute top-2 left-2 flex h-5 w-5 items-center justify-center rounded border text-xs ${
                      isSelected ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-white bg-black/30 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                )}
              </div>
              <div className="p-2.5">
                <p className="line-clamp-2 text-xs text-neutral-700">{job.prompt}</p>
                <p className="mt-1 text-xs text-neutral-400">
                  {job.connectorName} · {JOB_STATUS_LABELS[job.status]} · {formatTime(job.createdAt)}
                </p>
              </div>
            </>
          )

          return (
            <div key={job.id} className="group relative">
              {selecting ? (
                <button
                  type="button"
                  onClick={() => toggle(job.id)}
                  className={`card block w-full overflow-hidden text-left ${isSelected ? 'border-neutral-900 ring-2 ring-neutral-900' : 'hover:border-neutral-400'}`}
                >
                  {card}
                </button>
              ) : (
                <Link href={`/generate/${job.id}`} className="card block overflow-hidden hover:border-neutral-400">
                  {card}
                </Link>
              )}
              {!selecting && (
                <button
                  type="button"
                  aria-label="删除这条记录"
                  title="删除"
                  disabled={pending}
                  onClick={() => remove([job.id])}
                  className="absolute top-2 right-2 rounded bg-white/90 px-2 py-0.5 text-xs text-red-600 shadow-sm hover:bg-white md:hidden md:group-hover:block"
                >
                  删除
                </button>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
