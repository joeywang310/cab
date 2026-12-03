import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { getCharacter, listCharacterRecentImages } from '@/lib/characters/repo'
import { connectorsFor, listConnectors } from '@/lib/connectors/repo'
import { CharacterEditor } from '../character-editor'
import { DeleteCharacterButton } from './delete-button'

export default function CharacterPage(props: PageProps<'/characters/[id]'>) {
  return (
    <div className="max-w-4xl">
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <Content params={props.params} />
      </Suspense>
    </div>
  )
}

async function Content({ params }: { params: PageProps<'/characters/[id]'>['params'] }) {
  const { id } = await params
  const [character, connectors] = await Promise.all([getCharacter(id), listConnectors()])
  if (!character) notFound()

  const recentImages = await listCharacterRecentImages(character.id)

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6">
        <div>
          <h1 className="text-xl font-semibold">{character.name}</h1>
          <p className="mt-1 text-sm text-neutral-500">参考照越多、外貌描述越具体，生成出来的长相越稳</p>
        </div>
        <DeleteCharacterButton id={character.id} name={character.name} />
      </div>
      <CharacterEditor
        character={character}
        visionConnectors={connectorsFor(connectors, 'vision')}
        recentImages={recentImages}
      />
    </>
  )
}
