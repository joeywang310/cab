'use client'

import { useRef, useState } from 'react'
import { ImagePlus, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { FileDrop } from '@/components/file-drop'
import type { Connector } from '@/lib/connectors/types'
import { blobToDataUrl, downscale } from '@/lib/image-client'
import { CHAT_MAX_IMAGES, extractShots, extractTheme, type ChatTurn } from '@/lib/series/chat'
import { cn } from '@/lib/utils'
import { chatForSeries } from './actions'

/** 一次请求里图片 base64 总长度上限，留出 JSON 其它部分的余量（Server Action 1MB） */
const MAX_TOTAL_IMAGE_CHARS = 850_000

export function SeriesChat({
  textConnectors,
  visionConnectors,
  onBusy,
  characterId,
  theme,
  shots,
  onProposal,
  onApplyTheme,
  onApplyShots,
  disabled,
}: {
  textConnectors: Connector[]
  visionConnectors: Connector[]
  onBusy: (busy: boolean) => void
  characterId?: string
  theme: string
  shots: string[]
  onProposal: (theme: string) => void
  onApplyTheme: (theme: string) => void
  onApplyShots: (shots: string[]) => void
  /** 表单正在创建套图 */
  disabled?: boolean
}) {
  const [connectorId, setConnectorId] = useState(textConnectors[0]?.id ?? '')
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [draft, setDraft] = useState('')
  const [pendingImages, setPendingImages] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(true)
  const endRef = useRef<HTMLDivElement>(null)

  const connector = textConnectors.find((c) => c.id === connectorId)
  const canReadImages = Boolean(connector?.capabilities.includes('vision'))
  // 带图对话要模型支持识图；连接器没开识图时提示换一个
  const visionHint = !canReadImages && visionConnectors.length > 0 && '这个连接器没开识图能力，发图前换一个'

  async function attach(files: File[]) {
    setError('')
    const room = CHAT_MAX_IMAGES - pendingImages.length
    if (room <= 0) return setError(`一次最多 ${CHAT_MAX_IMAGES} 张图`)
    const picked = files.slice(0, room)
    try {
      const added = await Promise.all(picked.map(async (f) => blobToDataUrl(await downscale(f, 896, 0.8))))
      const next = [...pendingImages, ...added]
      const total = next.reduce((n, s) => n + s.length, 0)
      if (total > MAX_TOTAL_IMAGE_CHARS) {
        // 超了就只留最后一张，而不是整个拒绝
        const last = next[next.length - 1]
        setPendingImages([last])
        toast.warning('图片加起来太大了，只保留最后一张')
        return
      }
      setPendingImages(next)
    } catch (e) {
      setError(`读取图片失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  async function send() {
    const text = draft.trim()
    if ((!text && pendingImages.length === 0) || sending || !connectorId) return
    setError('')

    const next: ChatTurn[] = [...turns, { role: 'user', text, ...(pendingImages.length && { images: pendingImages }) }]
    setTurns(next)
    setDraft('')
    setPendingImages([])
    onBusy(true)
    setSending(true)
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }))

    try {
      const res = await chatForSeries({
        connectorId,
        messages: next.map((t) => ({ role: t.role, text: t.text, ...(t.images && { images: t.images }) })),
        theme,
        shots,
        ...(characterId ? { characterId } : {}),
      })
      if (res.error) {
        setError(res.error)
        return
      }
      if (res.reply) {
        setTurns([...next, { role: 'assistant', text: res.reply }])
        const proposal = extractTheme(res.reply)
        if (proposal) onProposal(proposal)
        requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusy(false)
      setSending(false)
    }
  }

  function applyTheme(turn: ChatTurn) {
    const extracted = extractTheme(turn.text) ?? turn.text.trim()
    onApplyTheme(extracted)
  }

  function applyShots(turn: ChatTurn) {
    const extracted = extractShots(turn.text)
    if (!extracted.length) {
      toast.error('这条回复里没有【分镜】段落')
      return
    }
    onApplyShots(extracted)
  }

  if (!textConnectors.length) {
    return (
      <div className="card p-5 text-sm text-neutral-500">
        想先和 AI 聊清楚设定，需要一个开启「文本」能力的连接器，先到「AI 连接器」里配一个。
      </div>
    )
  }

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          className="shrink-0 text-sm font-medium hover:underline"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '收起对话' : '和 AI 聊聊这组要怎么拍'}
        </button>
        <span className="text-xs text-neutral-500">
          {open ? '聊到满意后，把结论一键填进下面的设定和分镜' : '提示词常要反复几轮才定下来，可以带图讨论'}
        </span>
        {turns.length > 0 && <span className="ml-auto text-xs text-neutral-400">{turns.length} 条消息</span>}
      </div>

      {open && (
        <div className="mt-4 flex flex-col gap-3">
          <label className="text-xs text-neutral-600">
            对话模型
            <select
              className="input mt-1 max-w-72"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
              disabled={sending}
            >
              {textConnectors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}（{c.models.text ?? '未设置模型'}）{c.capabilities.includes('vision') ? ' · 可看图' : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="flex max-h-96 min-h-24 flex-col gap-3 overflow-y-auto rounded-md bg-neutral-50 p-3">
            {turns.length === 0 && (
              <p className="text-xs leading-relaxed text-neutral-500">
                可以这样说：「想拍一组秋天在街边咖啡馆的照片，米色针织衫，胶片感，9
                张」，或者直接发一张参考图让我拆风格。
              </p>
            )}
            {turns.map((t, i) => (
              <div key={i} className={cn('flex flex-col gap-1', t.role === 'user' ? 'items-end' : 'items-start')}>
                <div
                  className={cn(
                    'max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap',
                    t.role === 'user'
                      ? 'bg-neutral-900 text-white'
                      : 'border border-neutral-200 bg-white text-neutral-800',
                  )}
                >
                  {t.text || <span className="opacity-60">（图片）</span>}
                </div>
                {t.images && t.images.length > 0 && (
                  <div className="flex gap-1.5">
                    {t.images.map((src, j) => (
                      // 用户自己刚发的图，不遮挡
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={j} src={src} alt="" className="h-20 w-16 rounded object-cover" />
                    ))}
                  </div>
                )}
                {t.role === 'assistant' && (
                  <div className="flex gap-2 text-xs">
                    <button type="button" className="text-neutral-500 hover:underline" onClick={() => applyTheme(t)}>
                      设为本组设定
                    </button>
                    {extractShots(t.text).length > 0 && (
                      <button type="button" className="text-neutral-500 hover:underline" onClick={() => applyShots(t)}>
                        用这套分镜
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {sending && <p className="text-xs text-neutral-400">AI 正在想…</p>}
            <div ref={endRef} />
          </div>

          {pendingImages.length > 0 && (
            <div className="flex gap-2">
              {pendingImages.map((src, i) => (
                <div key={i} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-16 w-12 rounded object-cover" />
                  <button
                    type="button"
                    aria-label="移除这张图"
                    onClick={() => setPendingImages((list) => list.filter((_, j) => j !== i))}
                    className="absolute -top-1.5 -right-1.5 rounded-full bg-neutral-900 p-0.5 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <FileDrop
              multiple
              disabled={sending}
              onFiles={attach}
              className="flex h-9 w-9 shrink-0 items-center justify-center"
            >
              <ImagePlus className="h-4 w-4" />
            </FileDrop>
            <textarea
              rows={2}
              className="input flex-1 resize-none py-1.5 text-sm"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // 回车发送，Shift+回车换行
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send()
                }
              }}
              placeholder="说说你想要的感觉，回车发送，Shift+回车换行"
              disabled={sending || disabled}
            />
            <button
              type="button"
              className="btn-primary h-9 gap-1.5 px-3"
              disabled={sending || disabled || (!draft.trim() && !pendingImages.length)}
              onClick={() => void send()}
            >
              <Send className="h-3.5 w-3.5" />
              发送
            </button>
          </div>

          {visionHint && <p className="text-xs text-amber-700">{visionHint}</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}
          {turns.length > 0 && (
            <button
              type="button"
              className="self-start text-xs text-neutral-400 hover:text-red-600"
              onClick={() => {
                setTurns([])
                setError('')
              }}
            >
              清空对话
            </button>
          )}
        </div>
      )}
    </div>
  )
}
