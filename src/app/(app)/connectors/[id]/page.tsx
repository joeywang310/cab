import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { getConnector } from '@/lib/connectors/repo'
import { ConnectorForm } from '../connector-form'

// 单项能力测试会真实调用一次厂商接口（出图可能 30–60 秒）
export const maxDuration = 300

export default function EditConnectorPage(props: PageProps<'/connectors/[id]'>) {
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-xl font-semibold">编辑连接器</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <EditForm params={props.params} />
      </Suspense>
    </div>
  )
}

async function EditForm({ params }: { params: PageProps<'/connectors/[id]'>['params'] }) {
  const { id } = await params
  const connector = /^[0-9a-f-]{36}$/i.test(id) ? await getConnector(id) : null
  if (!connector) notFound()
  return <ConnectorForm connector={connector} />
}
