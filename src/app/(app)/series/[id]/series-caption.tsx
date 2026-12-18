'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import type { Connector } from '@/lib/connectors/types'
import { formatCaption, type SeriesCaption } from '@/lib/series/caption'
import { generateSeriesCaption } from '../actions'

function CopyText({ text, label = '复制' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="shrink-0 text-xs text-neutral-500 hover:text-neutral-900"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          toast.error('浏览器不让写剪贴板，手动选中复制吧')
        }
      }}
    >
      {copied ? '已复制' : label}
    </button>
  )
}

/** 一键生成小红书文案：两个备选标题、正文、话题，各自可复制 */
export function SeriesCaptionPanel({
  seriesId,
  caption,
  textConnectors,
}: {
  seriesId: string
  caption: SeriesCaption | null
  textConnectors: Connector[]
}) {
  const [connectorId, setConnectorId] = useState(textConnectors[0]?.id ?? '')
  const [current, setCurrent] = useState(caption)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const tagsText = current?.tags.map((t) => `#${t}`).join(' ') ?? ''

  function generate() {
    setError('')
    startTransition(async () => {
      const res = await generateSeriesCaption({ seriesId, connectorId })
      if (res.error) setError(res.error)
      else if (res.caption) setCurrent(res.caption)
    })
  }

  return (
    <details className="card mb-6 p-4 text-sm" open={Boolean(current)}>
      <summary className="cursor-pointer font-medium">小红书文案</summary>
      <div className="mt-3 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          {textConnectors.length ? (
            <select className="input min-w-0 flex-1" value={connectorId} onChange={(e) => setConnectorId(e.target.value)}>
              {textConnectors.map((c) => (
                <option key={c.id} value={c.id}>{c.name}（{c.models.text ?? '未设置模型'}）</option>
              ))}
            </select>
          ) : (
            <p className="text-neutral-500">没有开启文本能力的连接器，先到「AI 连接器」配一个</p>
          )}
          <button type="button" className="btn-primary shrink-0" disabled={pending || !connectorId} onClick={generate}>
            {pending ? '生成中…' : current ? '重新生成' : '一键生成文案'}
          </button>
        </div>
        {error && <p className="text-red-600">{error}</p>}

        {current && (
          <>
            <div>
              <p className="label">标题（二选一）</p>
              <ul className="flex flex-col gap-1">
                {current.titles.map((t) => (
                  <li key={t} className="flex items-center gap-3 rounded-md bg-neutral-50 px-2.5 py-1.5">
                    <span className="min-w-0 flex-1">{t}</span>
                    <CopyText text={t} />
                    <CopyText text={formatCaption(current, t)} label="复制全文" />
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <p className="label mb-0">正文</p>
                <CopyText text={current.body} />
              </div>
              <p className="mt-1 rounded-md bg-neutral-50 p-2.5 leading-relaxed whitespace-pre-wrap">{current.body}</p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <p className="label mb-0">话题</p>
                <CopyText text={tagsText} />
              </div>
              <p className="mt-1 text-blue-700">{tagsText}</p>
            </div>
            <p className="rounded-md bg-amber-50 p-2.5 text-xs text-amber-800">
              发布时记得在小红书里勾选「内容由 AI 生成」的声明（平台要求 AI 生成内容主动标注）
            </p>
          </>
        )}
      </div>
    </details>
  )
}
