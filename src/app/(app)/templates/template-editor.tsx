'use client'

import { useActionState, useMemo, useRef, useState } from 'react'
import {
  missingVariables,
  renderTemplate,
  syncVariables,
  type PromptTemplate,
  type TemplateVariable,
  type TemplateVersion,
} from '@/lib/prompts/template'
import { useConfirm } from '@/components/confirm'
import type { Connector } from '@/lib/connectors/types'
import type { DescribeResult } from '@/lib/prompts/describe'
import { formatTime } from '@/lib/format'
import { deleteTemplate, duplicateTemplate, saveTemplate, type FormState } from './actions'
import { CopyButton } from './copy-button'
import { DescribePanel } from './describe-panel'

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="field-error">{errors[0]}</p> : null
}

export function TemplateEditor({
  template,
  versions = [],
  visionConnectors,
}: {
  template?: PromptTemplate
  versions?: TemplateVersion[]
  visionConnectors: Connector[]
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveTemplate, {})
  const confirm = useConfirm()
  const [content, setContent] = useState(template?.content ?? '')
  const [defs, setDefs] = useState<TemplateVariable[]>(template?.variables ?? [])
  const [testValues, setTestValues] = useState<Record<string, string>>({})
  const [loadedVersion, setLoadedVersion] = useState<number | null>(null)
  // 新建模版时默认展开「上传图片自动填写」
  const [showDescribe, setShowDescribe] = useState(!template)
  const [name, setName] = useState(template?.name ?? '')
  const [tags, setTags] = useState(template?.tags.join(', ') ?? '')
  const [description, setDescription] = useState(template?.description ?? '')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 变量列表始终跟随内容
  const variables = useMemo(() => syncVariables(content, defs), [content, defs])
  const preview = renderTemplate(content, variables, testValues)
  const missing = missingVariables(preview)
  const errors = state.fieldErrors ?? {}

  function updateVariable(name: string, patch: Partial<TemplateVariable>) {
    setDefs(variables.map((v) => (v.name === name ? { ...v, ...patch } : v)))
  }

  function insertVariable() {
    const name = prompt('变量名（如：主体、风格）')?.trim()
    if (!name || /[{}\s]/.test(name)) return
    const el = textareaRef.current
    const token = `{{${name}}}`
    const start = el?.selectionStart ?? content.length
    const end = el?.selectionEnd ?? content.length
    setContent(content.slice(0, start) + token + content.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  /** 名称、标签、说明、提示词四项一起填。已有内容会被覆盖，先确认一次 */
  async function applyDescribe(r: DescribeResult, mode: 'template' | 'prompt') {
    const filled = [
      name.trim() && '名称',
      tags.trim() && '标签',
      description.trim() && '说明',
      content.trim() && '提示词',
    ].filter(Boolean)
    if (
      filled.length &&
      !(await confirm({ title: '用 AI 结果覆盖？', description: `已填写的${filled.join('、')}会被替换。`, confirmText: '覆盖' }))
    ) {
      return
    }

    // AI 某项没给出时保留原值
    if (r.name) setName(r.name)
    if (r.tags.length) setTags(r.tags.join(', '))
    if (r.description) setDescription(r.description)
    setContent(mode === 'template' ? r.template : r.prompt)
    setDefs(mode === 'template' ? r.variables : [])
    setTestValues({})
    setShowDescribe(false)
  }

  async function loadVersion(v: TemplateVersion) {
    const ok = await confirm({
      title: `载入 v${v.version} 的内容？`,
      description: '编辑器里现在的提示词会被替换。保存后会生成一个新版本，历史版本不受影响。',
      confirmText: '载入',
    })
    if (!ok) return
    setContent(v.content)
    setDefs(v.variables)
    setLoadedVersion(v.version)
  }

  return (
    <>
    {showDescribe ? (
      <DescribePanel
        connectors={visionConnectors}
        onApply={applyDescribe}
        onClose={() => setShowDescribe(false)}
        title="上传参考图，AI 自动填写名称、标签、说明和提示词"
        showMeta
      />
    ) : (
      <button
        type="button"
        className="mb-6 flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-neutral-300 py-3 text-sm text-neutral-600 hover:border-neutral-400 hover:bg-white"
        onClick={() => setShowDescribe(true)}
      >
        上传参考图，AI 自动填写名称、标签、说明和提示词
      </button>
    )}
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
      <form action={formAction} className="card flex flex-col gap-5 p-4 sm:p-6">
        {template && <input type="hidden" name="id" value={template.id} />}
        <input type="hidden" name="variables" value={JSON.stringify(variables)} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="name">名称</label>
            <input
              id="name"
              name="name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：秋季穿搭封面"
              required
            />
            <FieldError errors={errors.name} />
          </div>
          <div>
            <label className="label" htmlFor="tags">标签</label>
            <input
              id="tags"
              name="tags"
              className="input"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="穿搭, 封面（逗号或空格分隔）"
            />
            <FieldError errors={errors.tags} />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="description">说明（可选）</label>
          <input
            id="description"
            name="description"
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="适用场景、效果备注"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="label mb-0" htmlFor="content">提示词</label>
            <div className="flex gap-3">
              <button
                type="button"
                className="text-xs text-neutral-600 hover:underline"
                onClick={() => {
                  setShowDescribe(true)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              >
                从图片生成
              </button>
              <button type="button" className="text-xs text-neutral-600 hover:underline" onClick={insertVariable}>
                + 插入变量
              </button>
            </div>
          </div>
          <textarea
            ref={textareaRef}
            id="content"
            name="content"
            rows={8}
            className="input font-mono leading-relaxed"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="{{主体}}，{{风格}}风格，柔和自然光，竖版 3:4，高细节"
            required
          />
          <p className="hint">用 {'{{变量名}}'} 标记可替换的部分，{content.length} / 8000 字</p>
          <FieldError errors={errors.content} />
        </div>

        {variables.length > 0 && (
          <div>
            <span className="label">变量</span>
            <div className="overflow-hidden rounded-md border border-neutral-200">
              <table className="w-full text-sm">
                <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                  <tr>
                    <th className="w-28 px-3 py-2 font-normal">变量</th>
                    <th className="px-3 py-2 font-normal">默认值</th>
                    <th className="px-3 py-2 font-normal">可选值（逗号分隔，留空为自由填写）</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {variables.map((v) => (
                    <tr key={v.name}>
                      <td className="px-3 py-2 font-mono text-xs">{v.name}</td>
                      <td className="px-2 py-1.5">
                        <input
                          className="input py-1"
                          value={v.default}
                          onChange={(e) => updateVariable(v.name, { default: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <OptionsInput
                          value={v.options}
                          onChange={(options) => updateVariable(v.name, { options })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <FieldError errors={errors.variables} />
          </div>
        )}

        {template && (
          <div>
            <label className="label" htmlFor="note">版本备注（可选）</label>
            <input
              id="note"
              name="note"
              className="input"
              key={loadedVersion ?? 'current'}
              defaultValue={loadedVersion ? `恢复自 v${loadedVersion}` : ''}
              placeholder="这次改了什么，只有提示词或变量变化时才会生成新版本"
            />
          </div>
        )}

        {state.error && <p className="text-sm text-red-600">{state.error}</p>}

        <div className="flex items-center gap-3 border-t border-neutral-200 pt-5">
          <button className="btn-primary" disabled={pending}>
            {pending ? '保存中…' : '保存'}
          </button>
          {template && (
            <>
              <a href={`/generate?template=${template.id}`} className="btn">
                用它生成图片
              </a>
              <button type="button" className="btn" onClick={() => duplicateTemplate(template.id)}>
                复制为新模版
              </button>
              <button
                type="button"
                className="btn-danger ml-auto"
                onClick={async () => {
                  const ok = await confirm({
                    title: `删除模版「${template.name}」？`,
                    description: '全部历史版本会一起删除，不能恢复。',
                    destructive: true,
                  })
                  if (ok) await deleteTemplate(template.id)
                }}
              >
                删除
              </button>
            </>
          )}
        </div>
      </form>

      <aside className="flex flex-col gap-6">
        <section className="card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium">预览</h2>
            <CopyButton text={preview} label="复制提示词" />
          </div>
          {variables.length > 0 && (
            <div className="mb-3 flex flex-col gap-2">
              {variables.map((v) => (
                <label key={v.name} className="flex items-center gap-2 text-xs">
                  <span className="w-16 shrink-0 truncate text-neutral-500">{v.name}</span>
                  {v.options.length ? (
                    <select
                      className="input py-1"
                      value={testValues[v.name] ?? ''}
                      onChange={(e) => setTestValues({ ...testValues, [v.name]: e.target.value })}
                    >
                      <option value="">{v.default ? `默认：${v.default}` : '请选择'}</option>
                      {v.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      className="input py-1"
                      placeholder={v.default || '未设默认值'}
                      value={testValues[v.name] ?? ''}
                      onChange={(e) => setTestValues({ ...testValues, [v.name]: e.target.value })}
                    />
                  )}
                </label>
              ))}
            </div>
          )}
          <p className="whitespace-pre-wrap rounded-md bg-neutral-50 p-3 text-sm leading-relaxed">
            {preview || <span className="text-neutral-400">输入提示词后在这里预览</span>}
          </p>
          {missing.length > 0 && <p className="mt-2 text-xs text-amber-700">未填写：{missing.join('、')}</p>}
        </section>

        {versions.length > 0 && (
          <section className="card p-4">
            <h2 className="mb-3 text-sm font-medium">历史版本</h2>
            <ol className="flex flex-col divide-y divide-neutral-100">
              {versions.map((v) => (
                <li key={v.version} className="py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium">v{v.version}</span>
                    {v.version === template?.currentVersion && (
                      <span className="rounded bg-neutral-900 px-1.5 text-white">当前</span>
                    )}
                    <span className="text-neutral-400">{formatTime(v.createdAt)}</span>
                    {v.version !== template?.currentVersion && (
                      <button type="button" className="ml-auto text-neutral-600 hover:underline" onClick={() => loadVersion(v)}>
                        载入
                      </button>
                    )}
                  </div>
                  {v.note && <p className="mt-0.5 text-neutral-600">{v.note}</p>}
                  <p className="mt-0.5 line-clamp-2 text-neutral-400" title={v.content}>{v.content}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>
    </div>
    </>
  )
}

function parseOptions(text: string) {
  return [...new Set(text.split(/[,，]/).map((s) => s.trim()).filter(Boolean))]
}

/** 逗号分隔的可选值输入，失焦时才规整文本，避免输入时光标跳动 */
function OptionsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join('，'))
  return (
    <input
      className="input py-1"
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        onChange(parseOptions(e.target.value))
      }}
      onBlur={() => setText(parseOptions(text).join('，'))}
    />
  )
}
