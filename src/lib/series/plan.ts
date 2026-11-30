/** 套图分镜规划：给文本模型的指令和对返回结果的解析，纯函数 */
import { z } from 'zod'

export const MIN_SHOTS = 2
export const MAX_SHOTS = 18
export const DEFAULT_SHOTS = 9

export type Shot = {
  index: number
  /** 这一张独有的部分：景别、角度、动作、表情、道具 */
  shot: string
  /** 被内容审核拒绝后自动改写过：这里存改写前的原句 */
  rewrittenFrom?: string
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

export function planUserPrompt(theme: string, characterName?: string, firstShot?: string) {
  return [
    characterName && `人物：${characterName}`,
    `本组设定：${theme.trim()}`,
    // 参考照已经定了第 1 张，其余分镜要和它错开
    firstShot && `第 1 张已经定好，照着用户的参考照拍：${firstShot.trim()}。你要输出全部分镜，第 1 个原样用这句，其余分镜的景别和动作都要和它不同`,
  ]
    .filter(Boolean)
    .join('\n')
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

/** 从参考照拆出来的套图设定 */
export type ThemeFromImage = {
  title: string
  /** 本组设定：服装、场景、光线、风格、画幅 */
  theme: string
  /** 参考照本身的景别和动作，作为第 1 个分镜 */
  shot: string
}

/** 让识图模型把一张照片拆成「全组共用的设定」和「这一张独有的分镜」 */
export const THEME_FROM_IMAGE_SYSTEM = `你是小红书人像套图的摄影指导。用户给你一张参考照，想按它的风格拍一整组照片。
把照片拆成两部分：

1. theme：全组共用、每张都不变的部分
   - 依次写：画幅比例（看照片长宽判断，如 3:4 竖版）、摄影风格（胶片/手机抓拍/棚拍/杂志等）、场景与环境、光线与时间、色调、服装和配饰
   - 服装写清颜色、款式、材质；场景写清地点和主要物件
   - 不写人物长相：脸型、五官、发型、发色、肤色、妆容一律不写，这些交给人物库，写了会和人物设定冲突
   - 不写这张照片的动作和景别
   - 不写身材、身体部位、暴露或性感相关的词，生图模型的内容审核会直接拒绝
   - 80–160 字，逗号分隔的短语，中文

2. shot：这张照片独有的部分
   - 景别、机位角度、动作、表情、手上的道具，20–50 字

3. title：给这组套图起个名字，4–10 个字

只输出 JSON，不要代码块，不要解释：
{"title": "...", "theme": "...", "shot": "..."}`

export const THEME_FROM_IMAGE_INSTRUCTION = '按要求拆解这张照片，只输出 JSON。'

const themeSchema = z.object({
  title: z.string().trim().min(1).max(100),
  theme: z.string().trim().min(1).max(2000),
  shot: z.string().trim().min(1).max(500),
})

// 长相交给人物库。小模型常常不听「不写长相」的要求，这里把明显的长相短语剔掉
const APPEARANCE_WORDS = /(发|头发|刘海|马尾|眼|眉|睫毛|鼻|嘴|唇|脸|肤|皮肤|妆|雀斑|痣)/

function stripAppearance(theme: string) {
  const parts = theme.split(/[,，、]/).map((p) => p.trim()).filter(Boolean)
  // 服装相关的词里也可能出现「眼」「发」，比如「发箍」「眼镜」，这些保留
  const kept = parts.filter((p) => !APPEARANCE_WORDS.test(p) || /(箍|夹|饰|眼镜|墨镜|帽)/.test(p))
  return kept.length ? kept.join('，') : theme
}

export function parseThemeResponse(text: string): ThemeFromImage | null {
  const parsed = themeSchema.safeParse(extractJson(text))
  if (!parsed.success) return null
  return { ...parsed.data, theme: stripAppearance(parsed.data.theme) }
}
