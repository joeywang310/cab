'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { MaskedImage } from '@/components/masked-image'
import { formatTime } from '@/lib/format'
import type { SeriesSummary } from '@/lib/series/repo'

export function SeriesGrid({ list }: { list: SeriesSummary[] }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('全部')
  const matching = list.filter((s) =>
    [s.title, s.characterName].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const groups: Record<string, SeriesSummary[]> = {
    全部: matching,
    缺图: matching.filter((s) => s.doneCount < s.shotCount),
    已出齐: matching.filter((s) => s.doneCount === s.shotCount),
    已发布: matching.filter((s) => s.publish.publishedOn),
    未发布: matching.filter((s) => !s.publish.publishedOn),
  }
  const filtered = groups[status]
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <label className="relative w-full lg:max-w-xs">
          <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            aria-label="搜索套图或人物"
            placeholder={list.length >= 50 ? '搜索最近 50 组套图或人物' : '搜索套图或人物'}
            className="input pl-10"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {Object.entries(groups).map(([name, rows]) => (
            <button
              key={name}
              aria-pressed={status === name}
              onClick={() => setStatus(name)}
              className="rounded-lg px-1.5 py-2 text-xs sm:text-sm sm:px-2 text-neutral-600 hover:bg-neutral-100 aria-pressed:bg-violet-100 aria-pressed:font-medium aria-pressed:text-primary"
            >
              {name} <span className="text-xs tabular-nums">{rows.length}</span>
            </button>
          ))}
        </div>
      </div>
      {!filtered.length && <div className="card p-10 text-center text-sm text-neutral-500">没有符合条件的套图</div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
        {filtered.map((s) => (
          <Link key={s.id} href={`/series/${s.id}`} className="card overflow-hidden hover:border-neutral-400">
            <div className="relative aspect-[3/4] bg-neutral-100">
              {s.coverUrl ? (
                <MaskedImage src={s.coverUrl} className="h-full w-full" />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-neutral-400">
                  {s.runningCount ? '生成中…' : '还没有图'}
                </div>
              )}
              <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-neutral-900/70 px-2 py-1 text-xs text-white">
                {s.runningCount
                  ? '生成中'
                  : s.doneCount < s.shotCount
                    ? `缺 ${s.shotCount - s.doneCount} 张`
                    : `${s.doneCount} 张`}
              </span>
            </div>
            <div className="p-3">
              <p className="truncate text-sm font-medium">{s.title}</p>
              <p className="mt-1 truncate text-xs text-neutral-500">
                {[s.characterName, `${s.doneCount}/${s.shotCount} 张`, formatTime(s.createdAt).split(' ')[0]]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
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
    </>
  )
}
