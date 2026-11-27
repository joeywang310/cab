import { Suspense } from 'react'
import { listConnectors } from '@/lib/connectors/repo'
import { CharacterEditor } from '../character-editor'

export default function NewCharacterPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="mb-1 text-xl font-semibold">新建人物</h1>
      <p className="mb-6 text-sm text-neutral-500">
        先写名称和外貌描述。创建后上传参考照，或者用描述先生成一张定妆照
      </p>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <NewCharacterForm />
      </Suspense>
    </div>
  )
}

async function NewCharacterForm() {
  const connectors = await listConnectors()
  return (
    <CharacterEditor visionConnectors={connectors.filter((c) => c.enabled && c.capabilities.includes('vision'))} />
  )
}
