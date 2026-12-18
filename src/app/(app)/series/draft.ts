import { useEffect, useState } from 'react'
import { z } from 'zod'
import { MAX_SHOTS, MIN_SHOTS } from '@/lib/series/plan'

const frame = z.object({ shot: z.string().max(500), locked: z.boolean() })
const schema = z.object({
  title: z.string().max(100),
  theme: z.string().max(2000),
  characterId: z.string(),
  count: z.number().int().min(MIN_SHOTS).max(MAX_SHOTS),
  frames: z.array(frame).max(MAX_SHOTS),
  planId: z.string(),
  connectorId: z.string(),
  model: z.string().max(100),
  size: z.string(),
  price: z.string(),
  plannedTheme: z.string(),
  step: z.enum(['创作设定', '分镜设计', '确认生成']),
  mode: z.enum(['自己写', '上传参考图', '和 AI 聊', '复用套图']),
})
export type Draft = z.infer<typeof schema>
export type Frame = z.infer<typeof frame>

export function resizeFrames(frames: Frame[], count: number) {
  return Array.from({ length: count }, (_, i) => frames[i] ?? { shot: '', locked: false })
}

// 仅保存结构化文字，不保存参考图、聊天记录或签名 URL。
export function useDraft(key: string, initial: Draft) {
  const [draft, setDraft] = useState(initial)
  const [status, setStatus] = useState('正在读取草稿')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        const raw = sessionStorage.getItem(key)
        if (raw) {
          const value = schema.parse(JSON.parse(raw))
          setDraft(value)
          setStatus('已恢复本页草稿')
        } else setStatus('本标签页自动保存')
      } catch {
        setStatus('无法恢复本地草稿')
      }
      setReady(true)
    })
    return () => cancelAnimationFrame(id)
  }, [key])

  function change(patch: Partial<Draft>) {
    const next = { ...draft, ...patch }
    setDraft(next)
    try {
      sessionStorage.setItem(key, JSON.stringify(next))
      setStatus('草稿已存于本标签页')
    } catch {
      setStatus('草稿未保存，请勿刷新')
    }
  }

  function clear() {
    try {
      sessionStorage.removeItem(key)
    } catch {
      setStatus('无法清空本地草稿')
      return
    }
    setDraft(initial)
    setStatus('本标签页自动保存')
  }
  return { draft, change, clear, ready, status }
}
