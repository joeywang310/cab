import Link from 'next/link'
import { Suspense } from 'react'
import { listJobs } from '@/lib/generation/repo'
import { JobGrid } from './job-grid'

export default function HistoryPage() {
  return (
    <div className="max-w-6xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6">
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
  return <JobGrid jobs={jobs} />
}
