import Link from 'next/link'
import { Suspense } from 'react'
import { isR2Configured } from '@/lib/env'
import { listCharacters } from '@/lib/characters/repo'
import { listConnectors } from '@/lib/connectors/repo'
import { getJobPrompt } from '@/lib/generation/repo'
import { listTemplates } from '@/lib/prompts/repo'
import { NewJobForm } from './new-job-form'

// 创建任务的 Server Action 会在 after() 里调 API 出图，Hobby 上限 300 秒
export const maxDuration = 300

export default function GeneratePage(props: PageProps<'/generate'>) {
  return (
    <div className="max-w-6xl">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">生成图片</h1>
          <p className="mt-1 text-sm text-neutral-500">选模版、填变量，API 连接器直接出图，手动连接器上传你生成好的图</p>
        </div>
        <Link href="/generate/history" className="btn">
          生成记录
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <Form searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

async function Form({ searchParams }: { searchParams: PageProps<'/generate'>['searchParams'] }) {
  const { template, from, character } = await searchParams
  const [templates, connectors, characters, fromPrompt] = await Promise.all([
    listTemplates(),
    listConnectors(),
    listCharacters(),
    // 从图库「用此提示词生图」进来
    typeof from === 'string' && /^[0-9a-f-]{36}$/.test(from) ? getJobPrompt(from) : null,
  ])
  return (
    <NewJobForm
      templates={templates}
      connectors={connectors.filter((c) => c.enabled && c.capabilities.includes('image'))}
      visionConnectors={connectors.filter((c) => c.enabled && c.capabilities.includes('vision'))}
      characters={characters}
      initialTemplateId={typeof template === 'string' ? template : undefined}
      initialPrompt={fromPrompt ?? undefined}
      initialCharacterId={typeof character === 'string' ? character : undefined}
      r2Ready={isR2Configured()}
    />
  )
}
