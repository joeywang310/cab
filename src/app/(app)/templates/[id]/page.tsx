import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { listConnectors } from '@/lib/connectors/repo'
import { getTemplate, listVersions } from '@/lib/prompts/repo'
import { TemplateEditor } from '../template-editor'

export default function EditTemplatePage(props: PageProps<'/templates/[id]'>) {
  return (
    <div className="max-w-6xl">
      <h1 className="mb-6 text-xl font-semibold">编辑模版</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <Editor params={props.params} />
      </Suspense>
    </div>
  )
}

async function Editor({ params }: { params: PageProps<'/templates/[id]'>['params'] }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [template, versions, connectors] = await Promise.all([getTemplate(id), listVersions(id), listConnectors()])
  if (!template) notFound()
  // key：保存后版本号变化时重置编辑器状态
  return (
    <TemplateEditor
      key={template.currentVersion}
      template={template}
      versions={versions}
      visionConnectors={connectors.filter((c) => c.enabled && c.capabilities.includes('vision'))}
    />
  )
}
