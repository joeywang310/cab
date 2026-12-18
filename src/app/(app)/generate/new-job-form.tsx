'use client'

import { Sparkles, TextQuote } from 'lucide-react'

import { useActionState, useState } from 'react'
import type { Character } from '@/lib/characters/types'
import type { Connector } from '@/lib/connectors/types'
import { IMAGE_SIZES, IMAGE_SIZE_LABELS } from '@/lib/generation/types'
import { missingVariables, renderTemplate, type PromptTemplate } from '@/lib/prompts/template'
import { CopyButton } from '../templates/copy-button'
import { DescribePanel } from '../templates/describe-panel'
import { createImageJob, type CreateJobState } from './actions'

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="field-error">{errors[0]}</p> : null
}

export function NewJobForm({
  templates,
  connectors,
  visionConnectors,
  characters,
  initialTemplateId,
  initialPrompt,
  initialCharacterId,
  r2Ready,
}: {
  templates: PromptTemplate[]
  connectors: Connector[]
  visionConnectors: Connector[]
  characters: Character[]
  initialTemplateId?: string
  initialPrompt?: string
  initialCharacterId?: string
  r2Ready: boolean
}) {
  const [state, formAction, pending] = useActionState<CreateJobState, FormData>(createImageJob, {})
  const [templateId, setTemplateId] = useState(
    templates.some((t) => t.id === initialTemplateId) ? initialTemplateId! : '',
  )
  const [values, setValues] = useState<Record<string, string>>({})
  const [freePrompt, setFreePrompt] = useState(initialPrompt ?? '')
  const [showDescribe, setShowDescribe] = useState(false)
  const [connectorId, setConnectorId] = useState(connectors[0]?.id ?? '')
  const [characterId, setCharacterId] = useState(
    characters.some((c) => c.id === initialCharacterId) ? initialCharacterId! : '',
  )

  const template = templates.find((t) => t.id === templateId)
  const connector = connectors.find((c) => c.id === connectorId)
  const isManual = connector?.driver === 'manual'
  const character = characters.find((c) => c.id === characterId)
  const basePrompt = template ? renderTemplate(template.content, template.variables, values) : freePrompt
  // 选人物时提示词前面拼上固定外貌描述，和后端拼接规则一致
  const prompt = character?.description ? `${character.description.trim()}。${basePrompt}` : basePrompt
  const missing = missingVariables(prompt)
  const errors = state.fieldErrors ?? {}

  // 只记录模版里定义过的变量，换模版后旧值不带过去
  const usedValues = template
    ? Object.fromEntries(template.variables.map((v) => [v.name, values[v.name]?.trim() || v.default]))
    : {}

  return (
    <form action={formAction} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
      <input type="hidden" name="prompt" value={prompt} />
      <input type="hidden" name="variables" value={JSON.stringify(usedValues)} />
      {template && <input type="hidden" name="templateId" value={template.id} />}
      {template && <input type="hidden" name="templateVersion" value={template.currentVersion} />}

      <div className="card flex flex-col gap-5 p-4 sm:p-6">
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
          {character && (
            <p className={`mt-1 text-xs ${character.images.filter((x) => x.included).length ? 'text-neutral-500' : 'text-amber-700'}`}>
              {character.images.filter((x) => x.included).length
                ? `会用 ${character.images.filter((x) => x.included).length} 张参考照，走这个模型的改图接口`
                : '这个人物还没有参考照，先用文生图生成一张定妆照，再把它加进参考照'}
            </p>
          )}
          <FieldError errors={errors.characterId} />
        </div>

        <div>
          <label className="label" htmlFor="template">模版</label>
          <select
            id="template"
            className="input"
            value={templateId}
            onChange={(e) => {
              setTemplateId(e.target.value)
              setValues({})
            }}
          >
            <option value="">不使用模版，直接写提示词</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}（v{t.currentVersion}）
              </option>
            ))}
          </select>
        </div>

        {template ? (
          template.variables.length > 0 && (
            <div className="flex flex-col gap-3">
              <span className="label mb-0">变量</span>
              {template.variables.map((v) => (
                <label key={v.name} className="grid grid-cols-[72px_1fr] sm:grid-cols-[96px_1fr] items-center gap-3 text-sm">
                  <span className="truncate text-neutral-600">{v.name}</span>
                  {v.options.length ? (
                    <select
                      className="input"
                      value={values[v.name] ?? ''}
                      onChange={(e) => setValues({ ...values, [v.name]: e.target.value })}
                    >
                      <option value="">{v.default ? `默认：${v.default}` : '请选择'}</option>
                      {v.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      className="input"
                      placeholder={v.default || '必填'}
                      value={values[v.name] ?? ''}
                      onChange={(e) => setValues({ ...values, [v.name]: e.target.value })}
                    />
                  )}
                </label>
              ))}
            </div>
          )
        ) : (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="label mb-0" htmlFor="freePrompt">提示词</label>
              <button type="button" className="text-xs text-neutral-600 hover:underline" onClick={() => setShowDescribe((v) => !v)}>
                从图片生成
              </button>
            </div>
            {showDescribe && (
              <DescribePanel
                connectors={visionConnectors}
                onClose={() => setShowDescribe(false)}
                onApply={(r) => {
                  setFreePrompt(r.prompt)
                  setShowDescribe(false)
                }}
              />
            )}
            <textarea
              id="freePrompt"
              rows={6}
              className="input leading-relaxed"
              value={freePrompt}
              onChange={(e) => setFreePrompt(e.target.value)}
              placeholder="一件米色风衣，日系街拍，柔和自然光，竖版 3:4"
            />
          </div>
        )}
        <FieldError errors={errors.prompt} />

        <div>
          <label className="label" htmlFor="connectorId">连接器</label>
          {connectors.length ? (
            <select
              id="connectorId"
              name="connectorId"
              className="input"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
            >
              {connectors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}（{c.driver === 'manual' ? '手动上传' : 'API 生成'}）
                </option>
              ))}
            </select>
          ) : (
            <p className="text-sm text-neutral-500">没有开启图片能力的连接器，先去「AI 连接器」新建一个。</p>
          )}
          <FieldError errors={errors.connectorId} />
        </div>

        {connector && !isManual && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="model">模型</label>
              <input
                id="model"
                name="model"
                className="input"
                placeholder={connector.models.image ?? '必填'}
              />
              <FieldError errors={errors.model} />
            </div>
            <div>
              <label className="label" htmlFor="size">尺寸</label>
              <select id="size" name="size" className="input" defaultValue="">
                <option value="">厂商默认</option>
                {IMAGE_SIZES.map((s) => <option key={s} value={s}>{IMAGE_SIZE_LABELS[s]}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="n">数量</label>
              <select id="n" name="n" className="input" defaultValue="1">
                {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} 张</option>)}
              </select>
            </div>
          </div>
        )}

        {isManual && (
          <p className="rounded-md bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
            「{connector.name}」没有 API。创建任务后，复制提示词到{' '}
            {connector.config.website ? (
              <a href={connector.config.website} target="_blank" rel="noreferrer" className="underline">
                {connector.config.website}
              </a>
            ) : (
              '厂商网站'
            )}{' '}
            生成，再把图片拖回任务页上传。
          </p>
        )}

        {!r2Ready && (
          <p className="rounded-md bg-red-50 p-3 text-xs text-red-700">R2 还没配置，暂时无法保存图片。</p>
        )}
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}

        <div className="border-t border-neutral-200 pt-5">
          <button
            className="btn-primary w-full"
            disabled={pending || !connector || !prompt.trim() || missing.length > 0 || !r2Ready}
          >
            <Sparkles size={16} />{pending ? '创建中…' : isManual ? '创建任务' : '开始生成'}
          </button>
        </div>
      </div>

      <aside className="card h-fit p-5 lg:sticky lg:top-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><TextQuote size={18} className="text-primary" />最终提示词</h2>
          <CopyButton text={prompt} label="复制" />
        </div>
        <p className="min-h-32 rounded-md bg-neutral-50 p-4 whitespace-pre-wrap break-words text-sm leading-relaxed">
          {prompt || <span className="text-neutral-400">选择模版或输入提示词</span>}
        </p>
        {missing.length > 0 && <p className="mt-2 text-xs text-amber-700">还需填写：{missing.join('、')}</p>}
      </aside>
    </form>
  )
}
