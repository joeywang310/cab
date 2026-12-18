import { PageHead, LoadingCards } from '@/components/page-head'
import { SeriesGrid } from './series-grid'
import { Suspense } from 'react'
import { listSeries } from '@/lib/series/repo'

export default function SeriesListPage() {
  return (
    <div className="max-w-6xl">
      <PageHead title="套图" description="规划分镜，挑选和导出成片。" href="/series/new" action="新建套图" />
      <Suspense fallback={<LoadingCards />}>
        <SeriesList />
      </Suspense>
    </div>
  )
}

async function SeriesList() {
  const list = await listSeries()
  if (!list.length) {
    return <div className="card p-10 text-center text-sm text-neutral-500">还没有套图</div>
  }
  return <SeriesGrid list={list} />
}
