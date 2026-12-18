'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Check,
  ChevronRight,
  ImagePlus,
  Layers,
  MessagesSquare,
  PenLine,
  Plus,
  Sparkles,
  Undo2,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/confirm'
import { MaskedImage } from '@/components/masked-image'
import type { Character } from '@/lib/characters/types'
import type { Connector } from '@/lib/connectors/types'
import { DEFAULT_SERIES_SIZE, IMAGE_SIZES, IMAGE_SIZE_LABELS, type ImageSize } from '@/lib/generation/types'
import { DEFAULT_SHOTS, MAX_SHOTS, MIN_SHOTS, composeShotPrompt, type ThemeFromImage } from '@/lib/series/plan'
import type { SeriesTemplate } from '@/lib/series/repo'
import { createSeries, planShots } from './actions'
import { SeriesChat } from './chat-panel'
import { ReferencePanel } from './reference-panel'
import { resizeFrames, useDraft, type Draft, type Frame } from './draft'
import { Storyboard } from './storyboard'

const steps = ['创作设定', '分镜设计', '确认生成'] as const
const modes = ['自己写', '上传参考图', '和 AI 聊', '复用套图'] as const
const icons = [PenLine, ImagePlus, MessagesSquare, Layers]
const chip =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm hover:border-violet-300 aria-pressed:border-primary aria-pressed:bg-violet-50 aria-pressed:text-primary'
const panel = 'card flex min-w-0 flex-col gap-4 p-4 sm:p-5'

export function NewSeriesForm({
  estimates,
  owner,
  history,
  characters,
  imageConnectors,
  textConnectors,
  visionConnectors,
  initialCharacterId,
  template,
}: {
  estimates: Record<string, number>
  owner: string
  history: { id: string; title: string }[]
  characters: Character[]
  imageConnectors: Connector[]
  textConnectors: Connector[]
  visionConnectors: Connector[]
  initialCharacterId?: string
  template?: SeriesTemplate
}) {
  const router = useRouter()
  const confirm = useConfirm()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const [instruction, setInstruction] = useState('')
  const [proposal, setProposal] = useState('')
  const [undo, setUndo] = useState<Draft | null>(null)
  const [reset, setReset] = useState(0)
  const [busy, setBusy] = useState(false)
  const linked = imageConnectors.find((c) => c.id === template?.connectorId)
  const {
    draft: d,
    change: update,
    clear,
    ready,
    status,
  } = useDraft(`cab:series:v1:${owner}:${template?.id ?? initialCharacterId ?? 'new'}`, {
    title: template ? template.title.slice(0, 97) + '（新）' : '',
    theme: template?.theme ?? '',
    plannedTheme: template?.theme ?? '',
    characterId: characters.find((c) => c.id === initialCharacterId)?.id ?? '',
    connectorId: linked?.id ?? imageConnectors[0]?.id ?? '',
    model: linked ? (template?.model ?? '') : '',
    size: template ? (template.size ?? '') : DEFAULT_SERIES_SIZE,
    planId: textConnectors[0]?.id ?? '',
    price: '',
    step: '创作设定',
    mode: '自己写',
    count: template?.shots.length || DEFAULT_SHOTS,
    frames: template?.shots.map((s) => ({ shot: s.shot, locked: false })) ?? [],
  })
  const { frames, step, mode } = d
  const character = characters.find((c) => c.id === d.characterId)
  const connector = imageConnectors.find((c) => c.id === d.connectorId)
  const model = d.model.trim() || connector?.models.image
  const canPlan = textConnectors.some((c) => c.id === d.planId)
  const title =
    d.title.trim() ||
    d.theme
      .trim()
      .split(/[\n。，,；]/)[0]
      .slice(0, 20) ||
    '未命名套图'
  const invalid = !d.theme.trim() ? '先填写本组设定' : d.characterId && !character ? '人物已不可用，请重新选择' : ''
  const incomplete = frames.filter((f) => !f.shot.trim()).length
  const changed = !!d.plannedTheme && d.theme.trim() !== d.plannedTheme.trim()
  const blocker =
    invalid ||
    (frames.length < MIN_SHOTS || incomplete
      ? '请补全分镜'
      : !connector
        ? '请选择可用的出图连接器'
        : !model
          ? '请在高级设置中填写模型'
          : !IMAGE_SIZES.includes(d.size as ImageSize) && d.size
            ? '请重新选择尺寸'
            : '')
  const price = Number(d.price)
  const seconds = estimates[JSON.stringify([d.connectorId, model, d.size])]
  const refs = character?.images.filter((i) => i.included).length ?? 0
  const locked = frames.filter((f) => f.locked).length
  const index = steps.indexOf(step)
  function change(patch: Partial<Draft>) {
    // 手动修改后不再允许旧快照覆盖新输入。
    setUndo(null)
    update(patch)
  }
  function go(next: Draft['step'], patch: Partial<Draft> = {}) {
    setError('')
    update({ ...patch, step: next })
    window.scrollTo({ top: 0 })
  }
  function replace(next: Frame[]) {
    setUndo(d)
    update({ frames: next, count: next.length })
  }
  function restore() {
    if (!undo) return
    change(undo)
    setUndo(null)
    setError('')
  }
  async function applyTheme(theme: string, ref?: ThemeFromImage) {
    if (ref && frames[0]?.locked && frames.length > 1) return toast.error('请先解锁首个分镜')
    if (!theme.trim() || theme.length > 2000) return toast.error('设定请控制在 1–2000 字')
    if (
      d.theme.trim() &&
      !(await confirm({
        title: '替换当前设定？',
        description: ref ? '首个分镜也会替换为参考图的动作并锁定。' : '原分镜会保留，稍后可按新设定调整。',
      }))
    )
      return

    setUndo(d)
    update({
      theme,
      title: d.title || ref?.title.slice(0, 100) || '',
      ...(ref && { frames: [{ shot: ref.shot, locked: true }, ...frames.slice(1)] }),
    })
    setProposal('')
    toast.success('已更新本组设定')
  }
  async function applyShots(list: string[]) {
    if (list.length < MIN_SHOTS || list.length > MAX_SHOTS || list.some((s) => s.length > 500))
      return toast.error('需要 2–18 个分镜，每个不超过 500 字')
    if (frames.slice(list.length).some((f) => f.locked)) return toast.error('新方案会移除锁定分镜，请先解锁')
    if (
      frames.length &&
      !(await confirm({ title: '采用对话中的分镜？', description: '替换未锁定分镜，并保留已锁定的内容。' }))
    )
      return
    setUndo(d)
    update({
      frames: list.map((shot, i) => (frames[i]?.locked ? frames[i] : { shot, locked: false })),
      count: list.length,
      plannedTheme: d.theme,
    })
    toast.success(`已采用 ${list.length} 个分镜`)
  }
  async function manual() {
    if (frames.slice(d.count).some((f) => f.locked)) return toast.error('请先解锁超出目标张数的分镜')
    if (
      frames.length > d.count &&
      !(await confirm({
        title: '减少分镜数量？',
        description: `末尾 ${frames.length - d.count} 个分镜会被移除，可撤销。`,
      }))
    )
      return
    if (frames.length !== d.count) setUndo(frames.length ? d : null)
    go('分镜设计', { frames: resizeFrames(frames, d.count), plannedTheme: d.plannedTheme || d.theme })
  }
  function plan(target?: number) {
    if (invalid || !canPlan || pending) return
    if (frames.slice(d.count).some((f) => f.locked))
      return setError('目标张数少于已锁定分镜的位置，请先恢复原张数并解锁。')
    setError('')
    start(async () => {
      try {
        const res = await planShots({
          connectorId: d.planId,
          theme: d.theme,
          characterId: d.characterId || undefined,
          count: d.count,
          existing: frames,
          instruction:
            target !== undefined
              ? '保留其他动作，仅更换指定分镜'
              : instruction.trim() ||
                (changed ? '沿用原动作，修正和新场景、服装不一致的道具和动作' : '重新安排不同景别和动作'),
          target: target === undefined ? undefined : target + 1,
        })
        if (!res.shots) return setError(res.error || '未收到分镜，请重试')
        const next = resizeFrames(frames, d.count)
        for (const s of res.shots) if (!next[s.index - 1].locked) next[s.index - 1] = { shot: s.shot, locked: false }
        setUndo(d)
        go('分镜设计', { frames: next, plannedTheme: target === undefined ? d.theme : d.plannedTheme })
        if (target === undefined) setInstruction('')
        toast.success(target === undefined ? '分镜已更新，可撤销' : `已更新分镜 ${target + 1}`)
      } catch (e) {
        setError(e instanceof Error ? e.message : '规划失败，请稍后重试')
      }
    })
  }
  function submit(trial: boolean) {
    if (blocker || pending) return
    const data = new FormData()
    const fields = {
      title,
      theme: d.theme,
      characterId: d.characterId,
      connectorId: d.connectorId,
      model: d.model.trim(),
      size: d.size,
      mode: trial ? 'trial' : 'all',
      shots: JSON.stringify(frames.map((f, i) => ({ index: i + 1, shot: f.shot }))),
    }
    for (const [key, value] of Object.entries(fields)) data.set(key, value)
    setError('')
    start(async () => {
      try {
        const result = await createSeries({}, data)
        if (!result.id)
          return setError(
            result.error ||
              Object.values(result.fieldErrors ?? {})
                .flat()
                .join('，') ||
              '创建失败',
          )
        clear()
        router.replace('/series/' + result.id)
      } catch (e) {
        setError(e instanceof Error ? e.message : '创建失败，请检查生成记录')
      }
    })
  }
  if (!ready)
    return (
      <p role="status" className="text-sm text-neutral-500">
        正在读取草稿…
      </p>
    )
  const back = (
    <button className="btn" onClick={() => go(steps[index - 1])}>
      上一步
    </button>
  )
  const planModel = (
    <details className="text-sm text-neutral-600">
      <summary>规划模型 · {textConnectors.find((c) => c.id === d.planId)?.name ?? '未配置'}</summary>
      <select
        aria-label="规划模型"
        className="input mt-2"
        value={d.planId}
        onChange={(e) => change({ planId: e.target.value })}
      >
        {!canPlan && <option value="">请选择文本连接器</option>}
        {textConnectors.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} · {c.models.text}
          </option>
        ))}
      </select>
    </details>
  )
  const warning = changed && (
    <p className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
      设定已变更，请核对原分镜中的场景、服装和道具。可以让 AI 调整未锁定的分镜。
    </p>
  )
  const undoButton = undo && (
    <button className="inline-flex items-center gap-1 text-xs text-primary" onClick={restore}>
      <Undo2 size={14} />
      撤销上次调整
    </button>
  )
  return (
    <fieldset disabled={pending || busy} className="min-w-0">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h1>新建套图</h1>
        <div className="flex items-center gap-3 text-xs text-neutral-500">
          {status}
          <button
            disabled={busy}
            className="hover:text-primary"
            onClick={async () => {
              if (
                await confirm({ title: '重置这份草稿？', description: '清空本次编辑和对话，已生成的作品不受影响。' })
              ) {
                clear()
                setUndo(null)
                setProposal('')
                setInstruction('')
                setError('')
                setReset(reset + 1)
              }
            }}
          >
            重置
          </button>
        </div>
      </div>
      <nav aria-label="创建进度" className="mb-5 flex items-center gap-1 sm:gap-3">
        {steps.map((v, i) => (
          <button
            key={v}
            disabled={i >= index || busy}
            aria-current={i === index ? 'step' : undefined}
            onClick={() => go(v)}
            className={`flex items-center gap-1 text-xs sm:gap-2 sm:text-sm ${i <= index ? 'font-medium text-primary' : 'text-neutral-500'}`}
          >
            {i > 0 && <ChevronRight size={14} className="text-neutral-300" />}
            <span
              className={`grid size-5 place-items-center rounded-full text-xs sm:size-7 ${i === index ? 'bg-primary text-white' : i < index ? 'bg-violet-100' : 'bg-neutral-200'}`}
            >
              {i < index ? <Check size={14} /> : i + 1}
            </span>
            {v}
          </button>
        ))}
      </nav>
      <div hidden={index !== 0} key={reset}>
        <section className="card mb-4 p-4">
          <div className="mb-3 flex justify-between">
            <h2 className="text-sm font-semibold">选择人物</h2>
            <Link href="/characters/new" className="text-xs text-primary">
              ＋ 新建人物
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            <button aria-pressed={!d.characterId} className={chip} onClick={() => change({ characterId: '' })}>
              <UserRound size={17} />
              不指定人物
            </button>
            {characters.map((c) => (
              <button
                key={c.id}
                className={chip}
                aria-pressed={c.id === d.characterId}
                onClick={() => change({ characterId: c.id })}
              >
                {c.images[0] && <MaskedImage src={c.images[0].thumbUrl} className="size-9 rounded-full" />}
                {c.name}
                <span className="text-xs text-neutral-500">{c.images.filter((a) => a.included).length} 张参考照</span>
              </button>
            ))}
          </div>
        </section>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {modes.map((v, i) => {
            const Icon = icons[i]
            return (
              <button
                key={v}
                className={chip}
                disabled={busy}
                aria-pressed={mode === v}
                onClick={() => change({ mode: v })}
              >
                <Icon size={16} />
                {v}
              </button>
            )
          })}
        </div>
        {template && (
          <p className="mb-3 text-sm text-primary">
            已复用「{template.title}」，修改不会影响原作品。
            {mode !== '和 AI 聊' && (
              <button className="underline" onClick={() => change({ mode: '和 AI 聊' })}>
                让 AI 换场景或穿搭
              </button>
            )}
          </p>
        )}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="grid min-w-0 gap-4">
            <div hidden={mode !== '上传参考图'}>
              <ReferencePanel
                visionConnectors={visionConnectors}
                busy={pending}
                onBusy={setBusy}
                onResult={(ref) => applyTheme(ref.theme, ref)}
              />
            </div>
            <div hidden={mode !== '和 AI 聊'}>
              <SeriesChat
                textConnectors={textConnectors}
                visionConnectors={visionConnectors}
                characterId={d.characterId || undefined}
                theme={d.theme}
                shots={frames.map((f) => f.shot)}
                disabled={pending}
                onBusy={setBusy}
                onProposal={setProposal}
                onApplyTheme={applyTheme}
                onApplyShots={applyShots}
              />
            </div>
            {mode === '复用套图' && (
              <div className={panel}>
                <label className="label">
                  从最近的套图中选择
                  <select
                    className="input mt-2"
                    value={template?.id ?? ''}
                    onChange={(e) => {
                      if (e.target.value) router.push('/series/new?from=' + e.target.value)
                    }}
                  >
                    <option value="">请选择套图</option>
                    {history.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.title}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="hint">每套作品独立保存草稿。更换场景后，可用 AI 调整原有分镜。</p>
              </div>
            )}
            <section className={panel}>
              <label className="text-sm font-medium">
                本组设定
                <textarea
                  className="input mt-2 leading-relaxed font-normal"
                  rows={5}
                  value={d.theme}
                  maxLength={2000}
                  onChange={(e) => change({ theme: e.target.value })}
                  placeholder="例如，冬日下午的咖啡馆，米色大衣，窗边暖光，日系胶片质感…"
                />
              </label>
              <label className="text-sm font-medium">
                套图名称 <span className="text-xs font-normal text-neutral-500">可选</span>
                <input
                  className="input mt-2 font-normal"
                  maxLength={100}
                  value={d.title}
                  onChange={(e) => change({ title: e.target.value })}
                  placeholder={d.theme ? title : '留空时根据设定自动命名'}
                />
              </label>
              {warning}
              {undoButton}
            </section>
          </div>
          <aside className={panel + ' lg:sticky lg:top-6'}>
            {proposal && mode === '和 AI 聊' && (
              <div className="rounded-lg bg-violet-50 p-3 text-sm">
                <strong>AI 建议方案</strong>
                {proposal.split(/[；;]/).map((line, i) => {
                  const split = line.search(/[：:]/)
                  const label = split > 0 && split < 8 ? line.slice(0, split) : ''
                  return (
                    <label key={i} className="mt-2 block text-xs">
                      {label || '设定'}
                      <textarea
                        rows={2}
                        className="input mt-1"
                        value={label ? line.slice(split + 1) : line}
                        onChange={(e) => {
                          const lines = proposal.split(/[；;]/)
                          lines[i] = (label ? label + '：' : '') + e.target.value
                          setProposal(lines.join('；'))
                        }}
                      />
                    </label>
                  )
                })}
                <button className="btn" onClick={() => applyTheme(proposal)}>
                  采用这份方案
                </button>
              </div>
            )}
            <h2 className="text-sm font-semibold">计划张数</h2>
            <div className="flex flex-wrap gap-1">
              {[6, 9, 12].map((n) => (
                <button
                  key={n}
                  className={chip + ' px-2'}
                  aria-pressed={d.count === n}
                  onClick={() => change({ count: n })}
                >
                  {n} 张
                </button>
              ))}
              <select
                aria-label="自定义张数"
                className="input w-auto flex-1 px-1"
                value={[6, 9, 12].includes(d.count) ? '' : d.count}
                onChange={(e) => change({ count: Number(e.target.value) })}
              >
                <option value="" disabled>
                  自定义
                </option>
                {Array.from({ length: MAX_SHOTS - MIN_SHOTS + 1 }, (_, i) => i + MIN_SHOTS).map((n) => (
                  <option key={n} value={n}>
                    {n} 张
                  </option>
                ))}
              </select>
            </div>
            {planModel}
            {!!locked && <p className="hint">{locked} 个分镜已锁定，AI 规划时保留。</p>}
            <button
              className="btn-primary"
              disabled={!!invalid || !canPlan || busy || (locked === d.count && frames.length === d.count)}
              onClick={() => plan()}
            >
              <Sparkles size={16} />
              {pending ? '规划中…' : frames.length ? 'AI 调整分镜' : 'AI 规划分镜'}
            </button>
            <button className="btn" disabled={!!invalid || busy} onClick={manual}>
              {frames.length ? '查看并编辑分镜' : '手动设计分镜'}
            </button>
            <p className="hint">
              {invalid || (!canPlan ? '未配置文本模型，可以手动设计分镜。' : 'AI 规划仅生成文字，确认后才会出图。')}
            </p>
          </aside>
        </div>
      </div>
      {index === 1 && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <aside className={panel + ' lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1'}>
            <div className="flex flex-wrap justify-between gap-2">
              <strong className="text-sm">
                {frames.length} 个分镜 · 锁定 {locked}
              </strong>
              {undoButton}
            </div>
            {warning}
            <details className="text-sm">
              <summary>查看本组设定</summary>
              <p className="mt-2 wrap-anywhere">{d.theme}</p>
            </details>
            {planModel}
            {canPlan && (
              <>
                <textarea
                  aria-label="批量调整要求"
                  className="input"
                  rows={2}
                  maxLength={500}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="例如，保留动作，换成室内场景，增加两个近景"
                />
                <button className="btn" disabled={locked === frames.length} onClick={() => plan()}>
                  {pending ? '正在调整…' : instruction.trim() ? 'AI 批量调整' : '重新规划未锁定分镜'}
                </button>
              </>
            )}
            <p className="hint">拖动手柄或用箭头排序。锁定后保留分镜文字，调整顺序仍然有效。</p>
          </aside>
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <Storyboard
              frames={frames}
              replace={replace}
              edit={(next) => change({ frames: next })}
              canPlan={canPlan}
              retry={plan}
            />
            <button
              className="btn mt-3 w-full"
              disabled={frames.length >= MAX_SHOTS}
              onClick={() => replace([...frames, { shot: '', locked: false }])}
            >
              <Plus size={16} />
              添加分镜
            </button>
            <div className="card sticky bottom-2 z-10 mt-4 flex flex-wrap items-center justify-between gap-2 p-3 shadow-lg">
              {back}
              <span className="text-xs text-neutral-500">
                {incomplete ? `还有 ${incomplete} 个空白分镜` : `已填写 ${frames.length} 张`}
              </span>
              <button className="btn-primary" disabled={!!incomplete || !!invalid} onClick={() => go('确认生成')}>
                下一步
              </button>
            </div>
          </div>
        </div>
      )}
      {index === 2 && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className={panel}>
            <h2 className="text-lg font-semibold wrap-anywhere">{title}</h2>
            <p className="text-sm text-neutral-500">
              {character?.name ?? '不指定人物'} · {refs} 张人物参考照 · 共 {frames.length} 张
            </p>
            {character && !refs && <p className="text-xs text-amber-700">未使用人物参考照，仅按外貌文字出图。</p>}
            <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">{d.theme}</p>
            {warning}
            <details open className="rounded-lg bg-neutral-50 p-3 text-sm">
              <summary className="font-medium">首张完整提示词</summary>
              <p className="mt-2 leading-relaxed wrap-anywhere">
                {composeShotPrompt({ appearance: character?.description, theme: d.theme, shot: frames[0]?.shot ?? '' })}
              </p>
            </details>
            <details className="text-sm">
              <summary>查看全部分镜</summary>
              {frames.map((f, i) => (
                <p key={i} className="mt-3 wrap-anywhere">
                  {i + 1}. {f.shot}
                </p>
              ))}
            </details>
          </section>
          <aside className={panel}>
            <h2 className="font-semibold">出图设置</h2>
            <p className="text-sm break-all">
              {connector?.name ?? '未配置连接器'} · {model || '未指定模型'}
            </p>
            <label className="text-sm">
              尺寸
              <select
                className="input mt-2"
                value={d.size}
                onChange={(e) => change({ size: e.target.value, price: '' })}
              >
                <option value="">厂商默认</option>
                {IMAGE_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {IMAGE_SIZE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <details className="text-sm" open={!connector || !model}>
              <summary>高级设置</summary>
              <label className="mt-3 block">
                出图连接器
                <select
                  className="input mt-1"
                  value={d.connectorId}
                  onChange={(e) => change({ connectorId: e.target.value, model: '', price: '' })}
                >
                  {!connector && <option value="">请选择</option>}
                  {imageConnectors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {!imageConnectors.length && (
                <Link className="text-primary" href="/connectors">
                  配置图片连接器
                </Link>
              )}
              <label className="mt-3 block">
                模型
                <input
                  className="input mt-1"
                  value={d.model}
                  placeholder={connector?.models.image || '请输入模型'}
                  maxLength={100}
                  onChange={(e) => change({ model: e.target.value, price: '' })}
                />
              </label>
              <label className="mt-3 block">
                每张单价（元，可选）
                <input
                  className="input mt-1"
                  type="number"
                  min="0"
                  step="any"
                  value={d.price}
                  onChange={(e) => change({ price: e.target.value })}
                />
              </label>
            </details>
            {seconds && <p className="hint">同模型、同尺寸的历史单张耗时中位数约 {seconds} 秒，仅供参考。</p>}
            {price > 0 && Number.isFinite(price) && (
              <p className="text-xs text-neutral-600">
                按填写的单价估算，试拍 ¥{price.toFixed(2)}，整组 ¥{(price * frames.length).toFixed(2)}。不含规划和重试。
              </p>
            )}
            <p className="hint">
              试拍会保留整套分镜，只生成第一张。在成片页确认效果后可补齐剩余 {frames.length - 1}{' '}
              张。出图调用可能产生费用。
            </p>
            {blocker && <p className="field-error">{blocker}</p>}
            <button className="btn" disabled={!!blocker} onClick={() => submit(true)}>
              先试生成 1 张
            </button>
            <button className="btn-primary" disabled={!!blocker} onClick={() => submit(false)}>
              {pending ? '正在提交…' : `生成全部 ${frames.length} 张`}
            </button>
            {back}
          </aside>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="sticky bottom-20 z-20 mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm break-words text-red-700"
        >
          {error}
          <button className="ml-3 underline" onClick={() => setError('')}>
            关闭
          </button>
        </div>
      )}
    </fieldset>
  )
}
