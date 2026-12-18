import { PageHead, LoadingCards } from '@/components/page-head'
import { Suspense } from 'react'
import { listJobs } from '@/lib/generation/repo'
import { JobGrid } from './job-grid'

export default function HistoryPage() {
  return (
    <div className="max-w-6xl">
      <PageHead title="生成记录" description="查看任务进度、生成结果和历史参数。" href="/generate" action="新建生成" />
      <Suspense fallback={<LoadingCards />}>
        <JobList />
      </Suspense>
    </div>
  )
}

async function JobList() {
  const jobs = await listJobs()
  return <JobGrid jobs={jobs} />
}
