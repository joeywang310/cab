import { Suspense } from 'react'
import { listCharacters } from '@/lib/characters/repo'
import { getDriver } from '@/lib/connectors/drivers'
import { listConnectors } from '@/lib/connectors/repo'
import { getSeriesTemplate } from '@/lib/series/repo'
import { NewSeriesForm } from '../new-series-form'

// 创建套图的 Server Action 会在 after() 里同时跑所有分镜，Hobby 上限 300 秒
export const maxDuration = 300

export default function NewSeriesPage(props: PageProps<'/series/new'>) {
  return (
    <div className="max-w-6xl">
      <h1 className="mb-1 text-xl font-semibold">新建套图</h1>
      <p className="mb-6 text-sm text-neutral-500">
        上传一张参考照让 AI 拆出风格，或者自己写本组设定，再让 AI 规划每张的景别和动作
      </p>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <Form searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

async function Form({ searchParams }: { searchParams: PageProps<'/series/new'>['searchParams'] }) {
  const { character, from } = await searchParams
  // ?from=<套图 id>：以那套为模板，设定、人物、出图设置和分镜都带过来
  const templateId = typeof from === 'string' && /^[0-9a-f-]{36}$/i.test(from) ? from : null
  const [characters, connectors, template] = await Promise.all([
    listCharacters(),
    listConnectors(),
    templateId ? getSeriesTemplate(templateId) : null,
  ])
  const enabled = connectors.filter((c) => c.enabled)
  return (
    <NewSeriesForm
      characters={characters}
      // 套图要批量调 API，手动连接器不行
      imageConnectors={enabled.filter((c) => c.capabilities.includes('image') && getDriver(c.driver).generateImage)}
      textConnectors={enabled.filter((c) => c.capabilities.includes('text') && getDriver(c.driver).generateText)}
      visionConnectors={enabled.filter((c) => c.capabilities.includes('vision') && getDriver(c.driver).describeImage)}
      initialCharacterId={typeof character === 'string' ? character : (template?.characterId ?? undefined)}
      template={template ?? undefined}
    />
  )
}
