import { requireOwner } from '@/lib/auth'
import { Suspense } from 'react'
import { listCharacters } from '@/lib/characters/repo'
import { connectorsFor, listConnectors } from '@/lib/connectors/repo'
import { getSeriesTemplate } from '@/lib/series/repo'
import { NewSeriesForm } from '../new-series-form'

// 创建套图的 Server Action 会在 after() 里同时跑所有分镜，Hobby 上限 300 秒
export const maxDuration = 300

export default function NewSeriesPage(props: PageProps<'/series/new'>) {
  return (
    <div className="max-w-6xl">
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
  const { supabase, userId } = await requireOwner()
  const [characters, connectors, template, history, timings] = await Promise.all([
    listCharacters(),
    listConnectors(),
    templateId ? getSeriesTemplate(templateId) : null,
    supabase
      .from('series_shoots')
      .select('id,title')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('generation_jobs')
      .select('connector_id,params,created_at,completed_at')
      .eq('user_id', userId)
      .eq('status', 'succeeded')
      .not('series_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(150),
  ])
  // 同连接器、模型和尺寸的单张历史中位数，仅下发汇总结果。
  const samples = new Map<string, number[]>()
  for (const job of timings.data ?? []) {
    const elapsed = Date.parse(job.completed_at) - Date.parse(job.created_at)
    if (!job.connector_id || !job.params?.model || !(elapsed > 0)) continue
    const key = JSON.stringify([job.connector_id, job.params.model, job.params.size || ''])
    const list = samples.get(key) ?? []
    list.push(elapsed)
    samples.set(key, list)
  }
  const estimates: Record<string, number> = {}
  for (const [key, list] of samples) {
    if (list.length < 3) continue
    list.sort((a, b) => a - b)
    const mid = Math.floor(list.length / 2)
    estimates[key] = Math.ceil((list[mid] + list[Math.floor((list.length - 1) / 2)]) / 2000)
  }
  return (
    <NewSeriesForm
      estimates={estimates}
      key={`${userId}:${templateId ?? character ?? 'new'}`}
      owner={userId}
      history={history.data ?? []}
      characters={characters}
      // 套图要批量调 API，手动连接器不行
      imageConnectors={connectorsFor(connectors, 'image', { requireApi: true })}
      textConnectors={connectorsFor(connectors, 'text')}
      visionConnectors={connectorsFor(connectors, 'vision')}
      initialCharacterId={typeof character === 'string' ? character : (template?.characterId ?? undefined)}
      template={template ?? undefined}
    />
  )
}
