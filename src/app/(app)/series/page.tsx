import Link from 'next/link'
import { Suspense } from 'react'
import { MaskedImage } from '@/components/masked-image'
import { formatTime } from '@/lib/format'
import { listSeries } from '@/lib/series/repo'

export default function SeriesListPage() {
  return (
    <div className="max-w-6xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6">
        <div>
          <h1 className="text-xl font-semibold">套图</h1>
          <p className="mt-1 text-sm text-neutral-500">同一个人物、同一套设定，AI 规划分镜，一次生成一组</p>
        </div>
        <Link href="/series/new" className="btn-primary">
          新建套图
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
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
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {list.map((s) => (
        <Link key={s.id} href={`/series/${s.id}`} className="card overflow-hidden hover:border-neutral-400">
          <div className="aspect-[3/4] bg-neutral-100">
            {s.coverUrl ? (
              <MaskedImage src={s.coverUrl} className="h-full w-full" />
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-neutral-400">
                {s.runningCount ? '生成中…' : '还没有图'}
              </div>
            )}
          </div>
          <div className="p-3">
            <p className="truncate text-sm font-medium">{s.title}</p>
            <p className="mt-0.5 text-xs text-neutral-500">
              {[s.characterName, `${s.doneCount}/${s.shotCount} 张`, s.runningCount ? `${s.runningCount} 张生成中` : '']
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="mt-0.5 text-xs text-neutral-400">{formatTime(s.createdAt)}</p>
            {s.publish.publishedOn && (
              <p className="mt-1 text-xs text-green-700">
                {s.publish.publishedOn.slice(5).replace('-', '/')} 已发{s.publish.platform}
                {[
                  s.publish.likes != null && `赞 ${s.publish.likes}`,
                  s.publish.collects != null && `藏 ${s.publish.collects}`,
                  s.publish.comments != null && `评 ${s.publish.comments}`,
                ]
                  .filter(Boolean)
                  .map((x) => ` · ${x}`)
                  .join('')}
              </p>
            )}
          </div>
        </Link>
      ))}
    </div>
  )
}
