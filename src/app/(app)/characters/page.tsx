import Link from 'next/link'
import { Suspense } from 'react'
import { MaskedImage } from '@/components/masked-image'
import { listCharacters } from '@/lib/characters/repo'

export default function CharactersPage() {
  return (
    <div className="max-w-6xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6">
        <div>
          <h1 className="text-xl font-semibold">人物</h1>
          <p className="mt-1 text-sm text-neutral-500">
            一组参考照加一段固定外貌描述，生成时带上它，同一张脸拍不同的照片
          </p>
        </div>
        <Link href="/characters/new" className="btn-primary">
          新建人物
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <CharacterList />
      </Suspense>
    </div>
  )
}

async function CharacterList() {
  const characters = await listCharacters()
  if (!characters.length) {
    return (
      <div className="card p-10 text-center text-sm text-neutral-500">
        还没有人物。新建一个人物，写一段外貌描述，生成一张定妆照作为第一张参考照。
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {characters.map((c) => {
        const cover = c.images[0]
        return (
          <Link key={c.id} href={`/characters/${c.id}`} className="card overflow-hidden hover:border-neutral-400">
            <div className="aspect-[3/4] bg-neutral-100">
              {cover ? (
                <MaskedImage src={cover.thumbUrl} className="h-full w-full" />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-neutral-400">还没有参考照</div>
              )}
            </div>
            <div className="p-3">
              <p className="truncate text-sm font-medium">{c.name}</p>
              <p className="mt-0.5 line-clamp-2 text-xs text-neutral-500">
                {c.description || '没有填写外貌描述'}
              </p>
              <p className="mt-1 text-xs text-neutral-400">{c.images.length} 张参考照</p>
            </div>
          </Link>
        )
      })}
    </div>
  )
}
