import { Search } from 'lucide-react'
import { PageHead, LoadingCards } from '@/components/page-head'
import Link from 'next/link'
import { Suspense } from 'react'
import { listGallery, listGalleryTags } from '@/lib/generation/repo'
import { Gallery } from './gallery'

export default function GalleryPage(props: PageProps<'/gallery'>) {
  return (
    <div className="max-w-7xl">
      <PageHead title="图库" description="按提示词查找图片，点击卡片查看创作详情。" href="/generate" action="新建生成" />
      <Suspense fallback={<LoadingCards />}>
        <GalleryContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

async function GalleryContent({ searchParams }: { searchParams: PageProps<'/gallery'>['searchParams'] }) {
  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q : ''
  const tag = typeof params.tag === 'string' ? params.tag : ''
  const [items, tags] = await Promise.all([listGallery({ q, tag }), listGalleryTags()])

  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm ${active ? 'bg-neutral-900 text-white' : 'bg-neutral-200/70 text-neutral-700 hover:bg-neutral-300/70'}`

  return (
    <>
      <form className="relative mb-5">
        <Search size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-neutral-400" />
        <input key={q} name="q" type="search" aria-label="搜索提示词" defaultValue={q} placeholder="搜索提示词…" className="input py-3 pr-18 pl-10" />
        <button className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg bg-violet-50 px-3 py-1.5 text-sm font-medium text-primary hover:bg-violet-100">搜索</button>
        {tag && <input type="hidden" name="tag" value={tag} />}
      </form>

      {tags.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Link href={{ pathname: '/gallery', query: q ? { q } : {} }} className={chip(!tag)}>
            全部
          </Link>
          {tags.map((t) => (
            <Link key={t} href={{ pathname: '/gallery', query: { ...(q && { q }), tag: t } }} className={chip(t === tag)}>
              {t}
            </Link>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="card p-10 text-center text-sm text-neutral-500">
          {q || tag ? '没有匹配的图片' : '还没有图片，先去生成一张'}
        </div>
      ) : (
        // key 让筛选条件变化时重置弹窗状态
        <Gallery key={`${q}|${tag}`} items={items} />
      )}
    </>
  )
}
