import Link from 'next/link'
import { Suspense } from 'react'
import { listGallery, listGalleryTags } from '@/lib/generation/repo'
import { Gallery } from './gallery'

export default function GalleryPage(props: PageProps<'/gallery'>) {
  return (
    <div className="max-w-7xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6">
        <div>
          <h1 className="text-xl font-semibold">图库</h1>
          <p className="mt-1 text-sm text-neutral-500">所有生成过的图片，点开查看提示词</p>
        </div>
        <Link href="/generate" className="btn-primary">
          新建生成
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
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
      <form className="mb-4">
        <input name="q" defaultValue={q} placeholder="搜索提示词…" className="input py-2.5" />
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
