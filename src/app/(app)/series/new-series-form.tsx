'use client'

import { useActionState, useState, useTransition } from 'react'
import type { Character } from '@/lib/characters/types'
import type { Connector } from '@/lib/connectors/types'
import { DEFAULT_SERIES_SIZE, IMAGE_SIZES, IMAGE_SIZE_LABELS } from '@/lib/generation/types'
import {
  DEFAULT_SHOTS,
  MAX_SHOTS,
  MIN_SHOTS,
  composeShotPrompt,
  type Shot,
  type ThemeFromImage,
} from '@/lib/series/plan'
import { createSeries, planShots, type CreateSeriesState } from './actions'
import { SeriesChat } from './chat-panel'
import { ReferencePanel } from './reference-panel'
import { useConfirm } from '@/components/confirm'
import type { SeriesTemplate } from '@/lib/series/repo'

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="field-error">{errors[0]}</p> : null
}

export function NewSeriesForm({
  characters,
  imageConnectors,
  textConnectors,
  visionConnectors,
  initialCharacterId,
  template,
}: {
  characters: Character[]
  imageConnectors: Connector[]
  textConnectors: Connector[]
  visionConnectors: Connector[]
  initialCharacterId?: string
  /** 以某套为模板新建时带过来的设定和分镜 */
  template?: SeriesTemplate
}) {
  const [state, formAction, pending] = useActionState<CreateSeriesState, FormData>(createSeries, {})
  const confirm = useConfirm()
  const [title, setTitle] = useState(template ? `${template.title}（新）` : '')
  const [characterId, setCharacterId] = useState(
    characters.some((c) => c.id === initialCharacterId) ? initialCharacterId! : '',
  )
  const [theme, setTheme] = useState(template?.theme ?? '')
  const [count, setCount] = useState(template?.shots.length || DEFAULT_SHOTS)
  const [planConnectorId, setPlanConnectorId] = useState(textConnectors[0]?.id ?? '')
  const [connectorId, setConnectorId] = useState(
    imageConnectors.find((c) => c.id === template?.connectorId)?.id ?? imageConnectors[0]?.id ?? '',
  )
  const [shots, setShots] = useState<Shot[]>(template?.shots ?? [])
  const [planError, setPlanError] = useState('')
  const [planning, startPlanning] = useTransition()
  // 从参考照拆出来的第 1 张分镜；规划时固定放在第一个
  const [firstShot, setFirstShot] = useState('')
  const [notice, setNotice] = useState('')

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

  /** 规划分镜。传参是因为识图回来时 state 还没更新，要直接用新值 */
  function plan(override?: { theme: string; firstShot: string }) {
    const useTheme = override?.theme ?? theme
    const useFirst = override?.firstShot ?? firstShot
    if (!useTheme.trim() || !planConnectorId) return
    setPlanError('')
    startPlanning(async () => {
      const res = await planShots({
        connectorId: planConnectorId,
        theme: useTheme,
        characterId: characterId || undefined,
        count,
        ...(useFirst.trim() && { firstShot: useFirst.trim() }),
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
        const first = useTheme.trim().split(/[\n。，,]/).map((x) => x.trim()).filter(Boolean)[0] ?? ''
        return first.length > 20 ? first.slice(0, 20) : first
      })
    })
  }

  /** 参考照识图完成：填设定和名称，然后直接规划分镜 */
  async function applyReference(result: ThemeFromImage) {
    if (
      theme.trim() &&
      theme.trim() !== result.theme &&
      !(await confirm({ title: '覆盖本组设定？', description: '用参考照的识图结果替换现在写的本组设定。', confirmText: '覆盖' }))
    ) {
      return
    }
    setTheme(result.theme)
    setFirstShot(result.shot)
    if (!title.trim()) setTitle(result.title)
    setNotice('已从参考照填好本组设定，正在规划分镜…')
    if (planConnectorId) plan({ theme: result.theme, firstShot: result.shot })
    else setNotice('已从参考照填好本组设定。没有文本连接器，分镜需要手动添加')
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
    <form action={formAction} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6">
      <input type="hidden" name="shots" value={JSON.stringify(filledShots)} />

      <div className="flex flex-col gap-6">
        {template && (
          <div className="card border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            以「{template.title}」为模板：本组设定、人物、出图设置和 {template.shots.length} 个分镜都已带过来。
            一般只要改本组设定里的场景和服装，分镜里提到旧场景的道具（比如落叶、长椅）顺手改掉就行
          </div>
        )}
        <ReferencePanel visionConnectors={visionConnectors} onResult={applyReference} busy={planning} />

        <SeriesChat
          textConnectors={textConnectors}
          visionConnectors={visionConnectors}
          characterId={characterId || undefined}
          theme={theme}
          shots={filledShots.map((s) => s.shot)}
          disabled={pending}
          onApplyTheme={(next) => setTheme(next)}
          onApplyShots={(list) => setShots(list.map((shot, i) => ({ index: i + 1, shot })))}
        />

        <div className="card flex flex-col gap-5 p-4 sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                    {c.name}（{c.images.filter((x) => x.included).length} 张参考照）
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
            {firstShot && (
              <p className="mt-1 flex items-start gap-2 text-xs text-neutral-600">
                <span className="shrink-0 rounded bg-neutral-100 px-1.5">第 1 张</span>
                <span className="min-w-0 flex-1">按参考照：{firstShot}</span>
                <button type="button" className="shrink-0 text-neutral-400 hover:text-red-600" onClick={() => setFirstShot('')}>
                  不固定
                </button>
              </p>
            )}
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
              onClick={() => plan()}
            >
              {planning ? '规划中…' : shots.length ? '重新规划' : 'AI 规划分镜'}
            </button>
          </div>
          {planError && <p className="text-sm text-red-600">{planError}</p>}
          {!planError && notice && planning && <p className="text-sm text-neutral-500">{notice}</p>}
          {!planError && notice && !planning && !shots.length && <p className="text-sm text-neutral-500">{notice}</p>}
        </div>

        {shots.length > 0 && (
          <div className="card p-4 sm:p-6">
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
              defaultValue={template?.model ?? ''}
              placeholder={connector?.models.image ?? '必填'}
            />
          </div>
          <div>
            <label className="label" htmlFor="size">尺寸</label>
            <select id="size" name="size" className="input" defaultValue={template ? (template.size ?? '') : DEFAULT_SERIES_SIZE}>
              <option value="">厂商默认</option>
              {IMAGE_SIZES.map((s) => <option key={s} value={s}>{IMAGE_SIZE_LABELS[s]}</option>)}
            </select>
          </div>
        </div>

        {character && (
          <p className={`text-xs ${character.images.filter((x) => x.included).length ? 'text-neutral-500' : 'text-amber-700'}`}>
            {character.images.filter((x) => x.included).length
              ? `每张都带上「${character.name}」的 ${character.images.filter((x) => x.included).length} 张参考照，走改图接口`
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
