'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import type { PublishRecord } from '@/lib/series/repo'
import { saveSeriesPublish } from '../actions'

function today() {
  // 按本地日期，不用 toISOString（那是 UTC，晚上会差一天）
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function toNumber(value: string) {
  const n = Number(value)
  return value.trim() === '' || !Number.isFinite(n) ? null : Math.max(0, Math.floor(n))
}

/** 发布记录：标记哪天发的，回头手动填点赞 / 收藏 / 评论 */
export function PublishPanel({ seriesId, publish }: { seriesId: string; publish: PublishRecord }) {
  const [publishedOn, setPublishedOn] = useState(publish.publishedOn ?? today())
  const [platform, setPlatform] = useState(publish.platform)
  const [url, setUrl] = useState(publish.url ?? '')
  const [likes, setLikes] = useState(publish.likes?.toString() ?? '')
  const [collects, setCollects] = useState(publish.collects?.toString() ?? '')
  const [comments, setComments] = useState(publish.comments?.toString() ?? '')
  const [pending, startTransition] = useTransition()
  const published = Boolean(publish.publishedOn)

  function save(clear = false) {
    startTransition(async () => {
      const res = await saveSeriesPublish({
        seriesId,
        publishedOn: clear ? null : publishedOn,
        platform,
        url: url.trim(),
        likes: toNumber(likes),
        collects: toNumber(collects),
        comments: toNumber(comments),
      })
      if (res.error) toast.error(res.error)
      else toast.success(clear ? '已取消发布标记' : '发布记录已保存')
    })
  }

  return (
    <details className="card mb-6 p-4 text-sm" open={published}>
      <summary className="cursor-pointer font-medium">
        发布记录
        {published && (
          <span className="ml-2 font-normal text-green-700">
            已于 {publish.publishedOn} 发到{publish.platform}
          </span>
        )}
      </summary>
      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="col-span-2">
          <label className="label" htmlFor="publishedOn">发布日期</label>
          <input id="publishedOn" type="date" className="input" value={publishedOn} onChange={(e) => setPublishedOn(e.target.value)} />
        </div>
        <div className="col-span-1">
          <label className="label" htmlFor="platform">平台</label>
          <input id="platform" className="input" value={platform} onChange={(e) => setPlatform(e.target.value)} />
        </div>
        <div className="col-span-3">
          <label className="label" htmlFor="publishUrl">笔记链接（可选）</label>
          <input id="publishUrl" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.xiaohongshu.com/..." />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="likes">点赞</label>
          <input id="likes" inputMode="numeric" className="input" value={likes} onChange={(e) => setLikes(e.target.value)} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="collects">收藏</label>
          <input id="collects" inputMode="numeric" className="input" value={collects} onChange={(e) => setCollects(e.target.value)} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="comments">评论</label>
          <input id="comments" inputMode="numeric" className="input" value={comments} onChange={(e) => setComments(e.target.value)} />
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className="btn-primary" disabled={pending || !publishedOn} onClick={() => save()}>
          {pending ? '保存中…' : published ? '更新数据' : '标记为已发布'}
        </button>
        {published && (
          <button type="button" className="text-xs text-neutral-500 hover:text-red-600" disabled={pending} onClick={() => save(true)}>
            取消发布标记
          </button>
        )}
        {publish.statsUpdatedAt && (
          <span className="ml-auto text-xs text-neutral-400">数据更新于 {new Date(publish.statsUpdatedAt).toLocaleString('zh-CN')}</span>
        )}
      </div>
    </details>
  )
}
