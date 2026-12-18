import { PageHead } from '@/components/page-head'
import { Suspense } from 'react'
import { isR2Configured } from '@/lib/env'
import { listCharacters } from '@/lib/characters/repo'
import { connectorsFor, listConnectors } from '@/lib/connectors/repo'
import { getJobPrompt } from '@/lib/generation/repo'
import { listTemplates } from '@/lib/prompts/repo'
import { NewJobForm } from './new-job-form'

// 创建任务的 Server Action 会在 after() 里调 API 出图，Hobby 上限 300 秒
export const maxDuration = 300

export default function GeneratePage(props: PageProps<'/generate'>) {
  return (
    <div className="max-w-6xl">
      <PageHead title="生成图片" description="选择人物，使用模版或直接描述你想要的画面。" href="/generate/history" action="生成记录" />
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
      connectors={connectorsFor(connectors, 'image')}
      visionConnectors={connectorsFor(connectors, 'vision')}
      characters={characters}
      initialTemplateId={typeof template === 'string' ? template : undefined}
      initialPrompt={fromPrompt ?? undefined}
      initialCharacterId={typeof character === 'string' ? character : undefined}
      r2Ready={isR2Configured()}
    />
  )
}
