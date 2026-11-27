'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import type { Connector } from '@/lib/connectors/types'
import type { DescribeLanguage, DescribeResult } from '@/lib/prompts/describe'
import { blobToDataUrl, downscale } from '@/lib/image-client'
import { describeImage } from './actions'

const ACCEPT = ['image/png', 'image/jpeg', 'image/webp']

/**
 * 上传或粘贴一张参考图，用视觉模型反推提示词。
 * 图片在浏览器里压缩到 1280px 后发给服务端，不存 R2。
 */
export function DescribePanel({
  connectors,
  onApply,
  onClose,
  title = '根据图片生成提示词',
  showMeta = false,
}: {
  connectors: Connector[]
  onApply: (result: DescribeResult, mode: 'template' | 'prompt') => void
  onClose: () => void
  title?: string
  /** 结果里是否展示名称、标签、说明（模版页要，生成页不要） */
  showMeta?: boolean
}) {
  const [connectorId, setConnectorId] = useState(connectors[0]?.id ?? '')
  const [language, setLanguage] = useState<DescribeLanguage>('zh')
  const [preview, setPreview] = useState<string | null>(null)
  const [image, setImage] = useState<string | null>(null)
  const [result, setResult] = useState<DescribeResult | null>(null)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  // 面板打开时，在页面任意位置粘贴图片都能识别
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => ACCEPT.includes(f.type))
      if (file) {
        e.preventDefault()
        void pick(file)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  async function pick(file: File) {
    setError('')
    setResult(null)
    if (!ACCEPT.includes(file.type)) return setError('只支持 PNG、JPEG、WebP')
    try {
      const small = await downscale(file, 1280, 0.85)
      setPreview(URL.createObjectURL(small))
      const dataUrl = await blobToDataUrl(small)
      setImage(dataUrl)
      // 选好图直接开始识别
      run(dataUrl)
    } catch {
      setError('读取图片失败')
    }
  }

  function run(img = image) {
    if (!img || !connectorId) return
    setError('')
    startTransition(async () => {
      const res = await describeImage({ connectorId, image: img, language })
      if (res.error) setError(res.error)
      else setResult(res.result!)
    })
  }

  if (!connectors.length) {
    return (
      <div className="card mb-6 p-4 text-sm">
        <div className="flex items-start justify-between">
          <p className="text-neutral-600">
            还没有开启「识图」能力的连接器。去「AI 连接器」编辑一个 OpenAI 兼容连接器，勾选「识图」并填一个视觉模型，例如通义的
            <code className="mx-1 rounded bg-neutral-100 px-1">qwen-vl-max</code>、智谱的
            <code className="mx-1 rounded bg-neutral-100 px-1">glm-4v-plus</code>。DeepSeek 目前不支持图片输入。
          </p>
          <button type="button" className="ml-4 text-neutral-400 hover:text-neutral-700" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="card mb-6 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium">{title}</h2>
        <button type="button" className="text-sm text-neutral-400 hover:text-neutral-700" onClick={onClose}>
          关闭
        </button>
      </div>

      <div className="grid grid-cols-[200px_minmax(0,1fr)] gap-4">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const f = e.dataTransfer.files[0]
            if (f) void pick(f)
          }}
          className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-md border-2 border-dashed border-neutral-300 text-xs text-neutral-500 hover:border-neutral-400"
        >
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="px-4 text-center leading-relaxed">点击选择、拖入或直接粘贴（⌘V）一张参考图</span>
          )}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT.join(',')}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void pick(f)
            e.target.value = ''
          }}
        />

        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center gap-2">
            <select className="input max-w-56" value={connectorId} onChange={(e) => setConnectorId(e.target.value)}>
              {connectors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.models.vision ? ` · ${c.models.vision}` : ''}
                </option>
              ))}
            </select>
            <select className="input w-32" value={language} onChange={(e) => setLanguage(e.target.value as DescribeLanguage)}>
              <option value="zh">中文提示词</option>
              <option value="en">英文提示词</option>
            </select>
            <button type="button" className="btn-primary" disabled={!image || pending} onClick={() => run()}>
              {pending ? '识别中…' : result ? '重新生成' : '生成提示词'}
            </button>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          {pending && <p className="text-sm text-neutral-500">视觉模型分析中，通常 5–30 秒…</p>}

          {result && (
            <div className="flex flex-col gap-3 text-sm">
              {showMeta && (
                <dl className="grid grid-cols-[48px_1fr] gap-x-2 gap-y-1 rounded-md bg-neutral-50 p-3 text-xs">
                  <dt className="text-neutral-500">名称</dt>
                  <dd>{result.name || '—'}</dd>
                  <dt className="text-neutral-500">标签</dt>
                  <dd>{result.tags.join('、') || '—'}</dd>
                  <dt className="text-neutral-500">说明</dt>
                  <dd>{result.description || '—'}</dd>
                </dl>
              )}
              <div>
                <p className="mb-1 text-xs text-neutral-500">模版（{result.variables.length} 个变量）</p>
                <p className="rounded-md bg-neutral-50 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{result.template}</p>
              </div>
              <div>
                <p className="mb-1 text-xs text-neutral-500">完整提示词</p>
                <p className="rounded-md bg-neutral-50 p-3 text-xs leading-relaxed whitespace-pre-wrap">{result.prompt}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-primary" onClick={() => onApply(result, 'template')}>
                  {showMeta ? '全部填入（提示词带变量）' : '填入（带变量）'}
                </button>
                <button type="button" className="btn" onClick={() => onApply(result, 'prompt')}>
                  {showMeta ? '全部填入（完整提示词）' : '填入（完整提示词）'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
