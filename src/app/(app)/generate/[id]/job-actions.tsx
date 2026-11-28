'use client'

import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useConfirm } from '@/components/confirm'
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
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()
  return (
    <button
      className="btn-danger"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: '删除这个任务？',
          description: '任务和它的全部图片都会删掉，存储里的文件也一起删除，不能恢复。',
          destructive: true,
        })
        if (ok) startTransition(() => deleteJob(jobId))
      }}
    >
      删除任务
    </button>
  )
}

export function DeleteAssetButton({ assetId }: { assetId: string }) {
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()
  return (
    <button
      className="rounded bg-white/90 px-2 py-0.5 text-xs text-red-600 hover:bg-white disabled:opacity-50"
      disabled={pending}
      onClick={async () => {
        if (await confirm({ title: '删除这张图片？', description: '删除后不能恢复。', destructive: true })) {
          startTransition(() => deleteAsset(assetId))
        }
      }}
    >
      {pending ? '删除中' : '删除'}
    </button>
  )
}
