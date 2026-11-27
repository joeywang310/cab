import Link from 'next/link'
import { Suspense } from 'react'
import { listConnectors } from '@/lib/connectors/repo'
import { DRIVER_META } from '@/lib/connectors/meta'
import { CAPABILITY_LABELS } from '@/lib/connectors/types'
import { DeleteConnectorButton } from './delete-button'
import { EnabledToggle } from './enabled-toggle'
import { TestButton } from './test-button'

export default function ConnectorsPage() {
  return (
    <div className="max-w-5xl">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">AI 连接器</h1>
          <p className="mt-1 text-sm text-neutral-500">管理生成图片、视频和文案所用的 AI 厂商</p>
        </div>
        <Link href="/connectors/new" className="btn-primary">
          新建连接器
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <ConnectorList />
      </Suspense>
    </div>
  )
}

async function ConnectorList() {
  const connectors = await listConnectors()

  if (connectors.length === 0) {
    return (
      <div className="card p-10 text-center text-sm text-neutral-500">
        还没有连接器。没有 API 的厂商（如 Muse）选「手动」驱动，有 API 的选「OpenAI 兼容接口」。
      </div>
    )
  }

  return (
    <div className="card divide-y divide-neutral-200">
      {connectors.map((c) => (
        <div key={c.id} className="flex items-start gap-6 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Link href={`/connectors/${c.id}`} className="font-medium hover:underline">
                {c.name}
              </Link>
              <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">
                {DRIVER_META[c.driver].label}
              </span>
              {c.capabilities.map((cap) => (
                <span key={cap} className="rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-600">
                  {CAPABILITY_LABELS[cap]}
                  {c.models[cap] ? ` · ${c.models[cap]}` : ''}
                </span>
              ))}
            </div>
            <div className="mt-1 truncate text-xs text-neutral-500">
              {c.baseUrl ?? c.config.website ?? (c.driver === 'anthropic' ? 'api.anthropic.com' : '—')}
              {c.apiKeyLast4 && <span className="ml-3 font-mono">****{c.apiKeyLast4}</span>}
            </div>
          </div>
          <TestButton id={c.id} />
          <EnabledToggle id={c.id} enabled={c.enabled} />
          <Link href={`/connectors/${c.id}`} className="btn">
            编辑
          </Link>
          <DeleteConnectorButton id={c.id} name={c.name} />
        </div>
      ))}
    </div>
  )
}
