'use client'

import { ArrowLeft, ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { failureAdvice } from '@/lib/series/finals'
import { type ReactNode, useRef, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useConfirm } from '@/components/confirm'
import { MaskedImage } from '@/components/masked-image'
import { usePreview, type PreviewImage } from '@/components/image-preview'
import type { Series, ShotCell } from '@/lib/series/repo'
import { deleteSeries, regenerateShot, regenerateSeriesShots, saveFinals } from '../actions'

const tabs = ['成片', '分镜与模型', '文案', '视频', '发布'] as const

export function SeriesWorkspace({
  series,
  editor,
  caption,
  video,
  publish,
}: {
  series: Series
  editor: ReactNode
  caption: ReactNode
  video: ReactNode
  publish: ReactNode
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('成片')
  const nav = useRef<HTMLElement>(null)
  const router = useRouter()
  const running = series.cells.some((c) => c.jobs[0]?.status === 'running')
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => router.refresh(), 4000)
    return () => clearInterval(t)
  }, [running, router])

  function settings() {
    setTab('分镜与模型')
    nav.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <nav
        ref={nav}
        aria-label="套图工作台"
        className="mb-4 flex scroll-mt-16 justify-between gap-1 border-b border-neutral-200 sm:justify-start sm:gap-5"
      >
        {tabs.map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
            className={`border-b-2 px-1 py-3 text-sm ${tab === name ? 'border-primary font-semibold text-primary' : 'border-transparent text-neutral-500 hover:text-neutral-900'}`}
          >
            {name}
          </button>
        ))}
      </nav>
      <div hidden={tab !== '成片'}>
        <Board series={series} settings={settings} />
      </div>
      {[editor, caption, video, publish].map((panel, index) => (
        <div key={tabs[index + 1]} hidden={tab !== tabs[index + 1]}>
          {panel}
        </div>
      ))}
    </>
  )
}

function Board({ series, settings }: { series: Series; settings: () => void }) {
  const [draft, setDraft] = useState<string[] | null>(null)
  const [saving, startSave] = useTransition()
  const [onlyFinals, setOnlyFinals] = useState(false)
  const rows = series.cells.map((cell) => ({
    cell,
    images: cell.jobs.flatMap((j) => j.assets.filter((a) => a.type === 'image')),
  }))
  const available = rows.filter((row) => row.images.length)
  const confirm = useConfirm()
  const [continuing, continueTrial] = useTransition()
  const remaining = rows.length - 1
  const trial =
    rows.length > 1 &&
    rows[0].images.length > 0 &&
    rows[0].cell.jobs[0]?.status !== 'running' &&
    rows.slice(1).every((row) => !row.cell.jobs.length)
  async function finishTrial() {
    if (
      !(await confirm({
        title: `继续生成剩余 ${remaining} 张？`,
        description: '保留首张试拍，只提交缺图的分镜。出图可能产生费用。',
        confirmText: '确认生成',
      }))
    )
      return
    continueTrial(async () => {
      try {
        await regenerateSeriesShots({ seriesId: series.id, mode: 'missing' })
        toast.success('已提交剩余分镜')
      } catch (e) {
        toast.error(e instanceof Error ? e.message : '提交失败')
      }
    })
  }
  const defaults = available.map((row) => row.images[0].id)
  const stored = series.params.finalIds
  const valid = (ids: string[]) => ids.filter((id) => available.some((row) => row.images.some((img) => img.id === id)))
  const saved = stored ? valid(stored) : defaults
  const ids = draft ? valid(draft) : saved
  const dirty = ids.join() !== saved.join()
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const selected = ids.map((id) => available.find((row) => row.images.some((img) => img.id === id))!)
  const visible = onlyFinals ? selected : rows
  const gallery: PreviewImage[] = visible.flatMap(({ cell, images }) => {
    const a = images.find((img) => ids.includes(img.id)) ?? images[0]
    return a ? [{ url: a.url, downloadUrl: a.downloadUrl, caption: `${cell.index}. ${cell.shot}` }] : []
  })

  function move(from: number, to: number) {
    const next = ids.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    setDraft(next)
  }

  function save() {
    startSave(async () => {
      try {
        const error = await saveFinals(series.id, ids)
        if (error) return void toast.error(error)
        setDraft(null)
        toast.success('已保存选片、封面和顺序')
      } catch {
        toast.error('保存失败，请稍后重试')
      }
    })
  }

  return (
    <>
      {trial && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-violet-50 p-4 text-sm text-primary">
          <span>首张已出图。满意后继续，或修改分镜再试拍。</span>
          <button className="btn-primary" disabled={continuing} onClick={finishTrial}>
            继续生成剩余 {remaining} 张
          </button>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <div className="mr-auto">
          <p className="text-sm font-medium">
            已选 {ids.length} 张 · 已出图 {available.length}/{rows.length}
          </p>
          <p className="mt-1 text-neutral-500">
            {dirty ? '选片尚未保存' : stored ? '已保存选片' : '默认选用各分镜最新图'} · 首张为封面
          </p>
        </div>
        {dirty && (
          <button className="text-neutral-500 hover:underline" disabled={saving} onClick={() => setDraft(null)}>
            撤销选片更改
          </button>
        )}
        {available.length < rows.length && (
          <button className="btn" onClick={settings}>
            补图设置
          </button>
        )}
        <button className="btn" onClick={() => setOnlyFinals(!onlyFinals)}>
          {onlyFinals ? '全部分镜' : '按成片顺序看'}
        </button>
        <button className="btn" disabled={saving || (!!stored && !dirty) || (!stored && !ids.length)} onClick={save}>
          {saving ? '保存中…' : '保存选片'}
        </button>
        {!!ids.length && (
          <a className="btn-primary" download href={`/api/series/${series.id}/zip?finals=${ids.join(',')}`}>
            导出成片
          </a>
        )}
      </div>
      {onlyFinals && !ids.length && (
        <p className="py-8 text-center text-sm text-neutral-500">回到全部分镜，勾选要导出的图片</p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {visible.map(({ cell, images }) => {
          const pos = ids.findIndex((id) => images.some((img) => img.id === id))
          return (
            <Cell
              key={cell.index}
              finalView={onlyFinals}
              seriesId={series.id}
              cell={cell}
              gallery={gallery}
              settings={settings}
              chosen={ids[pos]}
              controls={(assetId) => (
                <fieldset disabled={saving} className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex cursor-pointer items-center gap-1">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={ids[pos] === assetId}
                      onChange={() => {
                        const next = ids.slice()
                        if (pos < 0) next.push(assetId)
                        else if (ids[pos] === assetId) next.splice(pos, 1)
                        else next[pos] = assetId
                        setDraft(next)
                      }}
                    />
                    {pos < 0 ? '选入成片' : ids[pos] !== assetId ? '采用此版' : pos === 0 ? '封面' : `成片 ${pos + 1}`}
                  </label>
                  {pos >= 0 && ids[pos] === assetId && (
                    <>
                      {pos > 0 && (
                        <button className="hover:underline" onClick={() => move(pos, 0)}>
                          设封面
                        </button>
                      )}
                      <div className="ml-auto flex gap-1">
                        <button
                          className="rounded border border-neutral-200 p-1 disabled:opacity-30"
                          aria-label="提前一位"
                          disabled={!pos}
                          onClick={() => move(pos, pos - 1)}
                        >
                          <ArrowLeft size={15} />
                        </button>
                        <button
                          className="rounded border border-neutral-200 p-1 disabled:opacity-30"
                          aria-label="后移一位"
                          disabled={pos === ids.length - 1}
                          onClick={() => move(pos, pos + 1)}
                        >
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    </>
                  )}
                </fieldset>
              )}
            />
          )
        })}
      </div>
    </>
  )
}

function Cell({
  seriesId,
  cell,
  gallery,
  settings,
  chosen,
  controls,
  finalView,
}: {
  seriesId: string
  cell: ShotCell
  gallery: PreviewImage[]
  settings: () => void
  finalView: boolean
  chosen?: string
  controls: (id: string) => ReactNode
}) {
  const preview = usePreview()
  // 只看有图的历史结果，可以在这几次之间切换
  const results = cell.jobs.flatMap((j) => j.assets.filter((a) => a.type === 'image'))
  const [pick, setPick] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(cell.shot)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const latest = cell.jobs[0]
  const isRunning = latest?.status === 'running'
  const failed = latest?.status === 'failed'
  const asset = results.find((a) => !finalView && a.id === pick) ?? results.find((a) => a.id === chosen) ?? results[0]
  function regenerate(shot?: string) {
    setError('')
    startTransition(async () => {
      try {
        await regenerateShot({ seriesId, index: cell.index, shot })
        setEditing(false)
        setPick(undefined)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="relative aspect-[3/4] bg-neutral-100">
        {asset ? (
          <button
            type="button"
            className="block h-full w-full cursor-zoom-in"
            onClick={() => {
              // 正在看历史结果时只预览这一张；否则在整组里定位到这一格
              const at = gallery.findIndex((g) => g.url === asset.url)
              if (at >= 0) preview(gallery, at)
              else preview([{ url: asset.url, downloadUrl: asset.downloadUrl, caption: `${cell.index}. ${cell.shot}` }])
            }}
          >
            <MaskedImage key={asset.id} src={asset.thumbUrl} className="h-full w-full" />
          </button>
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-neutral-400">
            {isRunning ? '生成中…' : failed ? '生成失败' : '还没有结果'}
          </div>
        )}

        <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 text-xs text-white">分镜 {cell.index}</span>
        {isRunning && asset && (
          <span className="absolute top-2 right-2 rounded bg-blue-600 px-1.5 text-xs text-white">重新生成中</span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        {asset && controls(asset.id)}
        {!finalView && results.length > 1 && (
          <select
            className="w-full rounded border border-neutral-200 p-1 text-xs"
            aria-label={`分镜 ${cell.index} 的历史版本`}
            value={asset?.id}
            onChange={(e) => setPick(e.target.value)}
          >
            {results.map((a, i) => (
              <option key={a.id} value={a.id}>
                第 {results.length - i} 版{i === 0 ? ' · 最新' : ''}
                {chosen === a.id ? ' · 已选' : ''}
              </option>
            ))}
          </select>
        )}
        {editing ? (
          <textarea
            rows={3}
            className="input text-xs leading-relaxed"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        ) : (
          <p className="line-clamp-3 text-xs leading-relaxed text-neutral-600" title={cell.shot}>
            {cell.shot}
          </p>
        )}

        {cell.rewrittenFrom && !editing && (
          <p className="text-xs text-amber-700" title={`原分镜：${cell.rewrittenFrom}`}>
            原分镜被内容审核拒绝，已自动改写重试。原句：<span className="text-neutral-500">{cell.rewrittenFrom}</span>
          </p>
        )}
        {failed && latest.error && (
          <div className="rounded-md bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">
            {failureAdvice(latest.error)}
            <button onClick={settings} className="ml-1 underline">
              切换模型
            </button>
            <details>
              <summary className="cursor-pointer">错误详情</summary>
              <p className="break-all">{latest.error}</p>
            </details>
          </div>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          {editing ? (
            <>
              <button
                type="button"
                className="btn py-1 text-xs"
                disabled={pending || !draft.trim()}
                onClick={() => regenerate(draft)}
              >
                {pending ? '提交中…' : '按新分镜生成'}
              </button>
              <button
                type="button"
                className="text-xs text-neutral-500 hover:underline"
                onClick={() => {
                  setEditing(false)
                  setDraft(cell.shot)
                }}
              >
                取消
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn py-1 text-xs"
                disabled={pending || isRunning}
                onClick={() => regenerate()}
              >
                {pending ? '提交中…' : failed ? '重试' : '重新生成'}
              </button>
              <button
                type="button"
                className="text-xs text-neutral-500 hover:underline"
                onClick={() => setEditing(true)}
              >
                改分镜
              </button>
              {asset && (
                <a href={asset.downloadUrl} className="ml-auto text-xs text-neutral-500 hover:underline">
                  下载
                </a>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function DeleteSeriesButton({ id, title }: { id: string; title: string }) {
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      className="btn-danger"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: `删除套图「${title}」？`,
          description: '这组生成的所有图片会一起删掉，不能恢复。',
          destructive: true,
        })
        if (ok) startTransition(() => deleteSeries(id))
      }}
    >
      {pending ? '删除中…' : '删除套图'}
    </button>
  )
}
