'use client'

import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { deleteAsset, deleteJob, retryJob } from '../actions'

/** 生成中时每 3 秒刷新一次页面数据 */
export function PollWhileRunning({ running }: { running: boolean }) {
  const router = useRouter()
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => router.refresh(), 3000)
    return () => clearInterval(t)
  }, [running, router])
  return null
}

export function RetryButton({ jobId }: { jobId: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <button className="btn" disabled={pending} onClick={() => startTransition(() => retryJob(jobId))}>
      {pending ? '重试中…' : '重试'}
    </button>
  )
}

export function DeleteJobButton({ jobId }: { jobId: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <button
      className="btn-danger"
      disabled={pending}
      onClick={() => {
        if (confirm('删除这个任务和它的全部图片？R2 里的文件也会一起删掉。')) startTransition(() => deleteJob(jobId))
      }}
    >
      删除任务
    </button>
  )
}

export function DeleteAssetButton({ assetId }: { assetId: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <button
      className="rounded bg-white/90 px-2 py-0.5 text-xs text-red-600 hover:bg-white disabled:opacity-50"
      disabled={pending}
      onClick={() => {
        if (confirm('删除这张图片？')) startTransition(() => deleteAsset(assetId))
      }}
    >
      {pending ? '删除中' : '删除'}
    </button>
  )
}
