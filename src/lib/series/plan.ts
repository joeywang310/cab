/** 套图分镜规划：给文本模型的指令和对返回结果的解析，纯函数 */
import { z } from 'zod'

export const MIN_SHOTS = 2
export const MAX_SHOTS = 18
export const DEFAULT_SHOTS = 9

export type Shot = {
  index: number
  /** 这一张独有的部分：景别、角度、动作、表情、道具 */
  shot: string
}

export function planSystemPrompt(count: number) {
  // 景别配比按张数缩放，保证近、中、远都有
  const close = Math.max(1, Math.round(count / 3))
  const full = Math.max(1, Math.round(count / 4))
  const medium = Math.max(1, count - close - full)

  return `你是小红书人像套图的摄影指导。用户给你一组照片的「本组设定」（服装、场景、光线、风格），你来规划 ${count} 个分镜，让这组照片发出去像一次完整的拍摄。

规则：
- 每个分镜只写这一张独有的部分：景别、机位角度、动作、表情、手上的道具或互动的物件
- 不要重复本组设定里已经写过的服装、场景、光线、风格，也不要写人物长相
- 景别错开：近景/特写 ${close} 张，半身 ${medium} 张，全身 ${full} 张
- 动作和表情不能重复，至少有 1 张不看镜头、1 张有道具互动
- 第 1 张适合当封面：人物清楚、看镜头或有明显情绪
- 不写身材、身体部位、暴露或亲密动作，生图模型的内容审核会拒绝
- 每个分镜 20–50 字，用逗号分隔的短语，中文

只输出 JSON，不要代码块，不要解释：
{"shots": ["第1张的分镜", "第2张的分镜"]}`
}

export function planUserPrompt(theme: string, characterName?: string) {
  return `${characterName ? `人物：${characterName}\n` : ''}本组设定：${theme.trim()}`
}

const responseSchema = z.object({
  shots: z.array(z.string().trim().min(1).max(500)).min(1),
})

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const candidate = fenced ? fenced[1] : text
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(candidate.slice(start, end + 1))
  } catch {
    return null
  }
}

/** 解析模型返回的分镜。张数不对时截断或保留现有的，不足的由用户补 */
export function parsePlanResponse(text: string, count: number): Shot[] | null {
  const parsed = responseSchema.safeParse(extractJson(text))
  if (!parsed.success) return null
  return parsed.data.shots.slice(0, count).map((shot, i) => ({ index: i + 1, shot }))
}

/**
 * 每张图的最终提示词：人物外貌 + 本组设定 + 这张的分镜。
 * 顺序固定，越靠前的部分模型越重视，长相放最前面。
 */
export function composeShotPrompt(parts: { appearance?: string; theme: string; shot: string }) {
  return [parts.appearance, parts.theme, parts.shot]
    .map((p) => p?.trim().replace(/[。，,.\s]+$/, ''))
    .filter(Boolean)
    .join('。')
}
