'use client'

import { useActionState, useState, useTransition } from 'react'
import type { Character } from '@/lib/characters/types'
import type { Connector } from '@/lib/connectors/types'
import { IMAGE_SIZES } from '@/lib/generation/types'
import { DEFAULT_SHOTS, MAX_SHOTS, MIN_SHOTS, composeShotPrompt, type Shot } from '@/lib/series/plan'
import { createSeries, planShots, type CreateSeriesState } from './actions'

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="field-error">{errors[0]}</p> : null
}

export function NewSeriesForm({
  characters,
  imageConnectors,
  textConnectors,
  initialCharacterId,
}: {
  characters: Character[]
  imageConnectors: Connector[]
  textConnectors: Connector[]
  initialCharacterId?: string
}) {
  const [state, formAction, pending] = useActionState<CreateSeriesState, FormData>(createSeries, {})
  const [title, setTitle] = useState('')
  const [characterId, setCharacterId] = useState(
    characters.some((c) => c.id === initialCharacterId) ? initialCharacterId! : '',
  )
  const [theme, setTheme] = useState('')
  const [count, setCount] = useState(DEFAULT_SHOTS)
  const [planConnectorId, setPlanConnectorId] = useState(textConnectors[0]?.id ?? '')
  const [connectorId, setConnectorId] = useState(imageConnectors[0]?.id ?? '')
  const [shots, setShots] = useState<Shot[]>([])
  const [planError, setPlanError] = useState('')
  const [planning, startPlanning] = useTransition()

  const character = characters.find((c) => c.id === characterId)
  const connector = imageConnectors.find((c) => c.id === connectorId)
  const errors = state.fieldErrors ?? {}
  const filledShots = shots.filter((s) => s.shot.trim())

  // 按钮的禁用条件要写出来，否则用户只能盯着灰按钮猜
  const blockers = [
    !imageConnectors.length && '没有能用 API 出图的连接器，先去「AI 连接器」配一个',
    !title.trim() && '还没填套图名称',
    !theme.trim() && '还没填本组设定',
    filledShots.length < MIN_SHOTS && `分镜还不到 ${MIN_SHOTS} 张，先点「AI 规划分镜」或手动添加`,
  ].filter((x): x is string => Boolean(x))

  function plan() {
    setPlanError('')
    startPlanning(async () => {
      const res = await planShots({
        connectorId: planConnectorId,
        theme,
        characterId: characterId || undefined,
        count,
      })
      if (res.error) {
        setPlanError(res.error)
        return
      }
      if (!res.shots) return
      setShots(res.shots)
      // 名称没填时用本组设定的第一句，省得因为漏填一个输入框卡住
      setTitle((current) => {
        if (current.trim()) return current
        const first = theme.trim().split(/[\n。，,]/).map((x) => x.trim()).filter(Boolean)[0] ?? ''
        return first.length > 20 ? first.slice(0, 20) : first
      })
    })
  }

  function updateShot(i: number, text: string) {
    setShots((list) => list.map((s, j) => (j === i ? { ...s, shot: text } : s)))
  }

  function removeShot(i: number) {
    setShots((list) => list.filter((_, j) => j !== i).map((s, j) => ({ ...s, index: j + 1 })))
  }

  function addShot() {
    setShots((list) => [...list, { index: list.length + 1, shot: '' }])
  }

  return (
    <form action={formAction} className="grid grid-cols-[minmax(0,1fr)_360px] gap-6">
      <input type="hidden" name="shots" value={JSON.stringify(filledShots)} />

      <div className="flex flex-col gap-6">
        <div className="card flex flex-col gap-5 p-6">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="title">套图名称</label>
              <input
                id="title"
                name="title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：秋日咖啡馆"
              />
              <FieldError errors={errors.title} />
            </div>
            <div>
              <label className="label" htmlFor="characterId">人物</label>
              <select
                id="characterId"
                name="characterId"
                className="input"
                value={characterId}
                onChange={(e) => setCharacterId(e.target.value)}
              >
                <option value="">不使用人物</option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.images.length} 张参考照）
                  </option>
                ))}
              </select>
              <FieldError errors={errors.characterId} />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="theme">本组设定（全组共用）</label>
            <textarea
              id="theme"
              name="theme"
              rows={4}
              className="input leading-relaxed"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              placeholder="米色针织开衫配白色长裙，午后的日式咖啡馆，木质桌椅，窗边自然光，胶片质感，暖色调，9:16 竖版"
            />
            <p className="hint">写服装、场景、光线、风格、画幅。动作和景别不用写，交给每张的分镜</p>
            <FieldError errors={errors.theme} />
          </div>

          <div className="flex items-end gap-3 border-t border-neutral-200 pt-5">
            <div>
              <label className="label" htmlFor="count">张数</label>
              <select id="count" className="input" value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {Array.from({ length: MAX_SHOTS - MIN_SHOTS + 1 }, (_, i) => i + MIN_SHOTS).map((n) => (
                  <option key={n} value={n}>{n} 张</option>
                ))}
              </select>
            </div>
            <div className="flex-1">
              <label className="label" htmlFor="planConnector">用哪个文本模型规划</label>
              {textConnectors.length ? (
                <select
                  id="planConnector"
                  className="input"
                  value={planConnectorId}
                  onChange={(e) => setPlanConnectorId(e.target.value)}
                >
                  {textConnectors.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}（{c.models.text ?? '未设置模型'}）</option>
                  ))}
                </select>
              ) : (
                <p className="text-sm text-neutral-500">没有开启文本能力的连接器</p>
              )}
            </div>
            <button
              type="button"
              className="btn-primary"
              disabled={planning || !theme.trim() || !planConnectorId}
              onClick={plan}
            >
              {planning ? '规划中…' : shots.length ? '重新规划' : 'AI 规划分镜'}
            </button>
          </div>
          {planError && <p className="text-sm text-red-600">{planError}</p>}
        </div>

        {shots.length > 0 && (
          <div className="card p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-medium">分镜（{filledShots.length} 张）</h2>
              <span className="text-xs text-neutral-500">可以直接改，第 1 张是封面</span>
            </div>
            <ol className="flex flex-col gap-2">
              {shots.map((s, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-2 w-6 shrink-0 text-right text-xs text-neutral-400">{i + 1}</span>
                  <textarea
                    rows={2}
                    className="input flex-1 py-1.5 text-sm leading-relaxed"
                    value={s.shot}
                    onChange={(e) => updateShot(i, e.target.value)}
                  />
                  <button
                    type="button"
                    className="mt-1.5 rounded px-1.5 text-neutral-400 hover:text-red-600"
                    title="删除这个分镜"
                    onClick={() => removeShot(i)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ol>
            {shots.length < MAX_SHOTS && (
              <button type="button" className="mt-3 text-xs text-neutral-600 hover:underline" onClick={addShot}>
                ＋ 加一个分镜
              </button>
            )}
            <FieldError errors={errors.shots} />
          </div>
        )}
      </div>

      <aside className="card flex h-fit flex-col gap-4 p-4">
        <div>
          <label className="label" htmlFor="connectorId">出图连接器</label>
          {imageConnectors.length ? (
            <select
              id="connectorId"
              name="connectorId"
              className="input"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
            >
              {imageConnectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          ) : (
            <p className="text-sm text-neutral-500">没有能用 API 出图的连接器</p>
          )}
          <FieldError errors={errors.connectorId} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="model">模型</label>
            <input
              id="model"
              name="model"
              className="input"
              placeholder={connector?.models.image ?? '必填'}
            />
          </div>
          <div>
            <label className="label" htmlFor="size">尺寸</label>
            <select id="size" name="size" className="input" defaultValue="">
              <option value="">厂商默认</option>
              {IMAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>

        {character && (
          <p className={`text-xs ${character.images.length ? 'text-neutral-500' : 'text-amber-700'}`}>
            {character.images.length
              ? `每张都带上「${character.name}」的 ${character.images.length} 张参考照，走改图接口`
              : `「${character.name}」还没有参考照，只会把外貌描述拼进提示词，长相不一定一致`}
          </p>
        )}

        {filledShots[0] && (
          <div>
            <p className="mb-1 text-xs font-medium text-neutral-600">第 1 张的完整提示词</p>
            <p className="rounded-md bg-neutral-50 p-2.5 text-xs leading-relaxed whitespace-pre-wrap text-neutral-700">
              {composeShotPrompt({ appearance: character?.description, theme, shot: filledShots[0].shot })}
            </p>
          </div>
        )}

        {state.error && <p className="text-sm text-red-600">{state.error}</p>}

        <button className="btn-primary py-2.5" disabled={pending || blockers.length > 0}>
          {pending ? '创建中…' : `开始生成 ${filledShots.length || ''} 张`}
        </button>
        {blockers.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-amber-700">
            {blockers.map((b) => <li key={b}>· {b}</li>)}
          </ul>
        )}
        <p className="text-xs text-neutral-400">所有分镜同时生成，带参考图时每张约 1–2 分钟。不满意的在看板上单独重新生成</p>
      </aside>
    </form>
  )
}
