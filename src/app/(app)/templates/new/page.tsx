import { Suspense } from 'react'
import { connectorsFor, listConnectors } from '@/lib/connectors/repo'
import { TemplateEditor } from '../template-editor'

export default function NewTemplatePage() {
  return (
    <div className="max-w-6xl">
      <h1 className="mb-6 text-xl font-semibold">新建模版</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <Editor />
      </Suspense>
    </div>
  )
}

async function Editor() {
  const connectors = await listConnectors()
  return <TemplateEditor visionConnectors={connectorsFor(connectors, 'vision')} />
}
