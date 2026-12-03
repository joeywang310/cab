'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useConfirm } from '@/components/confirm'
import type { Connector } from '@/lib/connectors/types'
import { MAX_SHOTS, MIN_SHOTS } from '@/lib/series/plan'
import type { Series } from '@/lib/series/repo'
import { IMAGE_SIZES, IMAGE_SIZE_LABELS } from '@/lib/generation/types'
import { planShots, regenerateSeriesShots, updateSeriesSettings, updateSeriesShots } from '../actions'

/**
 * 已生成套图的分镜编辑：改文字、加减张数、触发重新生成。
 * 张数的增减通过增删分镜实现，序号按列表顺序重排。
 */
export function SeriesEditor({
  series,
  textConnectors,
  imageConnectors,
}: {
  series: Series
  textConnectors: Connector[]
  imageConnectors: Connector[]
}) {
  const router = useRouter()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  // fromIndex 记录这一条来自原来的第几个分镜，改张数时靠它把原来的图带过来
  const [shots, setShots] = useState<{ text: string; fromIndex: number | null }[]>(
    series.cells.map((c) => ({ text: c.shot, fromIndex: c.index })),
  )
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const [planConnectorId, setPlanConnectorId] = useState(textConnectors[0]?.id ?? '')
  const [planCount, setPlanCount] = useState(series.cells.length || 9)
  const [planning, setPlanning] = useState(false)

  // 出图设置：换连接器 / 换模型 / 换尺寸，保存后单张重新生成也按它来
  const [connectorId, setConnectorId] = useState(series.connectorId ?? imageConnectors[0]?.id ?? '')
  const [model, setModel] = useState(series.params.model ?? '')
  const [size, setSize] = useState(series.params.size ?? '')
  const connector = imageConnectors.find((c) => c.id === connectorId)
  const settingsChanged =
    connectorId !== (series.connectorId ?? '') ||
    model.trim() !== (series.params.model ?? '') ||
    size !== (series.params.size ?? '')

  const missing = series.cells.filter((c) => !c.jobs.some((j) => j.assets.length)).length
  const running = series.cells.some((c) => c.jobs[0]?.status === 'running')

  /**
   * 让 AI 按本组设定重新规划分镜。
   * 原来的图按位置保留（fromIndex），只是文字被替换，想配套的话再点「全部重新生成」。
   */
  async function replan() {
    setError('')
    const ok = await confirm({
      title: `让 AI 重新规划 ${planCount} 个分镜？`,
      description: '现有的分镜文字会被覆盖。已经生成的图先保留，需要的话再重新生成。',
      confirmText: '重新规划',
    })
    if (!ok) return

    setPlanning(true)
    try {
      const res = await planShots({
        connectorId: planConnectorId,
        theme: series.theme,
        characterId: series.characterId ?? undefined,
        count: planCount,
      })
      if (res.error) {
        setError(res.error)
        return
      }
      if (!res.shots) return
      setShots(
        res.shots.map((s, i) => ({
          text: s.shot,
          fromIndex: i + 1 <= series.cells.length ? i + 1 : null,
        })),
      )
      setDirty(true)
      toast.success('分镜已重新规划', { description: '确认无误后点「只保存」或「全部重新生成」' })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPlanning(false)
    }
  }

  /** 保存出图设置，不动图 */
  function saveSettings() {
    setError('')
    startTransition(async () => {
      try {
        await updateSeriesSettings({
          seriesId: series.id,
          connectorId,
          ...(model.trim() && { model: model.trim() }),
          ...(size && { size: size as (typeof IMAGE_SIZES)[number] }),
        })
        toast.success('出图设置已保存', { description: '之后单张重新生成也按这个模型' })
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  /** 用当前选的模型重新生成；分镜有改动时先保存分镜 */
  async function regenerateWithSettings(mode: 'missing' | 'all') {
    setError('')
    if (!model.trim() && !connector?.models.image) {
      setError('还没填模型，选一个连接器或手动填模型名')
      return
    }
    if (
      mode === 'all' &&
      !(await confirm({
        title: `重新生成全部 ${series.cells.length} 张？`,
        description: [
          `使用模型「${model.trim() || connector?.models.image}」。`,
          '旧图会保留，可以在格子里切换回去。',
        ],
        confirmText: '全部重新生成',
      }))
    ) {
      return
    }
    startTransition(async () => {
      try {
        if (dirty) {
          const filled = shots.filter((s) => s.text.trim())
          if (filled.length < MIN_SHOTS) {
            setError(`至少要 ${MIN_SHOTS} 个分镜`)
            return
          }
          await updateSeriesShots({
            seriesId: series.id,
            shots: filled.map((s) => ({ shot: s.text.trim(), fromIndex: s.fromIndex })),
          })
          setDirty(false)
        }
        await regenerateSeriesShots({
          seriesId: series.id,
          mode,
          connectorId,
          ...(model.trim() && { model: model.trim() }),
          ...(size && { size: size as (typeof IMAGE_SIZES)[number] }),
        })
        toast.success(mode === 'all' ? '已开始全部重新生成' : `已开始生成缺图的 ${missing} 张`)
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  function edit(i: number, text: string) {
    setShots((list) => list.map((x, j) => (j === i ? { ...x, text } : x)))
    setDirty(true)
  }

  function remove(i: number) {
    if (shots.length <= MIN_SHOTS) return
    setShots((list) => list.filter((_, j) => j !== i))
    setDirty(true)
  }

  function add() {
    if (shots.length >= MAX_SHOTS) return
    setShots((list) => [...list, { text: '', fromIndex: null }])
    setDirty(true)
  }

  /** 只保存分镜文字和数量，不触发生成 */
  async function save() {
    setError('')
    const filled = shots.filter((s) => s.text.trim())
    if (filled.length < MIN_SHOTS) return setError(`至少要 ${MIN_SHOTS} 个分镜`)

    // 删掉的分镜（包括删一个又加一个的情况）会连同它生成的图一起清理
    const kept = new Set(shots.map((s) => s.fromIndex))
    const removedCount = series.cells.filter((c) => !kept.has(c.index)).length
    if (
      removedCount &&
      !(await confirm({
        title: `删掉 ${removedCount} 个分镜？`,
        description: '这些分镜生成过的图片会一起删除，不能恢复。',
        destructive: true,
      }))
    ) {
      return
    }

    startTransition(async () => {
      try {
        await updateSeriesShots({
          seriesId: series.id,
          shots: filled.map((s) => ({ shot: s.text.trim(), fromIndex: s.fromIndex })),
        })
        setDirty(false)
        toast.success('分镜已保存')
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  return (
    <div className="card mb-6 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="text-sm font-medium hover:underline"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '收起分镜编辑' : '编辑分镜 / 数量'}
        </button>
        <span className="text-xs text-neutral-400">
          共 {series.cells.length} 张
          {missing > 0 && `，${missing} 张还缺图`}
        </span>

        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
          <button
            type="button"
            className="btn py-1 text-xs"
            disabled={pending || running || missing === 0}
            title="只给还没有图的分镜生成，已有图的不动"
            onClick={() => regenerateWithSettings('missing')}
          >
            {pending ? '提交中…' : `补齐缺图的 ${missing} 张`}
          </button>
          <button
            type="button"
            className="btn py-1 text-xs"
            disabled={pending || running}
            title="所有分镜按当前文字重新生成，旧图仍可切换查看"
            onClick={() => regenerateWithSettings('all')}
          >
            全部重新生成
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-4 border-t border-neutral-200 pt-4">
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 px-3 py-2">
            <span className="text-xs text-neutral-600">出图模型</span>
            <select
              className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-xs"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
            >
              {imageConnectors.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              className="w-full rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-xs sm:w-48"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={connector?.models.image ?? '模型名，例如 Qwen-Image-Edit'}
            />
            <select
              className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-xs"
              value={size}
              onChange={(e) => setSize(e.target.value)}
            >
              <option value="">厂商默认尺寸</option>
              {IMAGE_SIZES.map((s) => <option key={s} value={s}>{IMAGE_SIZE_LABELS[s]}</option>)}
            </select>
            <button
              type="button"
              className="btn py-0.5 text-xs"
              disabled={pending || !settingsChanged}
              onClick={saveSettings}
            >
              保存设置
            </button>
            <span className="text-xs text-neutral-400">
              {settingsChanged ? '改过，未保存' : '换模型后点下面的重新生成'}
            </span>
          </div>

          {textConnectors.length > 0 ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 px-3 py-2">
              <span className="text-xs text-neutral-600">AI 重新规划</span>
              <select
                className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-xs"
                value={planConnectorId}
                onChange={(e) => setPlanConnectorId(e.target.value)}
              >
                {textConnectors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.models.text ?? '未设置模型'}）
                  </option>
                ))}
              </select>
              <select
                className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-xs"
                value={planCount}
                onChange={(e) => setPlanCount(Number(e.target.value))}
              >
                {Array.from({ length: MAX_SHOTS - MIN_SHOTS + 1 }, (_, i) => i + MIN_SHOTS).map((n) => (
                  <option key={n} value={n}>{n} 张</option>
                ))}
              </select>
              <button
                type="button"
                className="btn py-0.5 text-xs"
                disabled={planning || pending || !planConnectorId}
                onClick={replan}
              >
                {planning ? '规划中…（可能要 1 分钟）' : '按本组设定重新规划'}
              </button>
              <span className="text-xs text-neutral-400">会覆盖下面的分镜文字</span>
            </div>
          ) : (
            <p className="mb-3 text-xs text-neutral-500">
              没有开启文本能力的连接器，无法用 AI 重新规划分镜，可以先手动改
            </p>
          )}

          <ol className="flex flex-col gap-2">
            {shots.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-2 w-6 shrink-0 text-right text-xs text-neutral-400">
                  {i + 1}
                  {i === 0 && <span className="block text-[10px] text-neutral-400">封面</span>}
                </span>
                <textarea
                  rows={2}
                  className="input flex-1 py-1.5 text-sm leading-relaxed"
                  value={item.text}
                  onChange={(e) => edit(i, e.target.value)}
                  placeholder="写这一张的景别、动作、表情"
                />
                <button
                  type="button"
                  className="mt-1.5 rounded px-1.5 text-neutral-400 hover:text-red-600 disabled:opacity-30"
                  disabled={shots.length <= MIN_SHOTS}
                  title={shots.length <= MIN_SHOTS ? `至少保留 ${MIN_SHOTS} 个分镜` : '删除这个分镜'}
                  onClick={() => remove(i)}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {shots.length < MAX_SHOTS && (
              <button type="button" className="text-xs text-neutral-600 hover:underline" onClick={add}>
                ＋ 加一个分镜
              </button>
            )}
            <span className="text-xs text-neutral-400">
              {shots.length} / {MAX_SHOTS}
            </span>
            <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
              <button type="button" className="btn py-1 text-xs" disabled={pending || !dirty} onClick={() => save()}>
                {pending ? '保存中…' : '只保存'}
              </button>
              <button
                type="button"
                className="btn-primary py-1 text-xs"
                disabled={pending}
                onClick={() => regenerateWithSettings('missing')}
              >
                保存并生成缺图的
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-neutral-400">
            改文字后点「全部重新生成」，已有图的格子点进去也能单独重生成
          </p>
        </div>
      )}

      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
