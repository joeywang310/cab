import Link from 'next/link'
import { Suspense } from 'react'
import { formatTime } from '@/lib/format'
import { listJobs } from '@/lib/generation/repo'
import { JOB_STATUS_LABELS } from '@/lib/generation/types'

export default function HistoryPage() {
  return (
    <div className="max-w-6xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">生成记录</h1>
        <Link href="/generate" className="btn-primary">
          新建生成
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <JobList />
      </Suspense>
    </div>
  )
}

async function JobList() {
  const jobs = await listJobs()
  if (!jobs.length) {
    return <div className="card p-10 text-center text-sm text-neutral-500">还没有生成记录</div>
  }

  return (
    <div className="grid grid-cols-4 gap-4">
      {jobs.map((job) => {
        const cover = job.assets[0]
        return (
          <Link key={job.id} href={`/generate/${job.id}`} className="card overflow-hidden hover:border-neutral-400">
            <div className="relative aspect-[3/4] bg-neutral-100">
              {cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={cover.thumbUrl} loading="lazy" alt="" className="h-full w-full object-cover" />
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
            </div>
            <div className="p-2.5">
              <p className="line-clamp-2 text-xs text-neutral-700">{job.prompt}</p>
              <p className="mt-1 text-xs text-neutral-400">
                {job.connectorName} · {JOB_STATUS_LABELS[job.status]} · {formatTime(job.createdAt)}
              </p>
            </div>
          </Link>
        )
      })}
    </div>
  )
}
