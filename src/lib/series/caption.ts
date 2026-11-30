/** 小红书文案：给文本模型的指令和对返回结果的解析，纯函数 */
import { z } from 'zod'

export type SeriesCaption = {
  /** 两个备选标题 */
  titles: string[]
  body: string
  /** 话题，不带 # */
  tags: string[]
  generatedAt: string
}

export const CAPTION_SYSTEM = `你是小红书博主，给一组刚拍好的照片写笔记文案。

要求：
- 标题 2 个备选，每个不超过 20 字，口语化，有画面感，可以带 1 个 emoji 但不要堆
- 正文 3–5 行，每行一句，像本人随手写的：说说在哪拍的、穿了什么、当时的感觉；最后一行用一个问句和读者互动（比如「你们最喜欢哪张？」）
- 不写身材、身体部位、性感、诱惑这类词，不夸大，不带营销腔，不写「AI」
- 话题 6–8 个：场景、穿搭、风格各几个，再加上人物名（如果给了）和「AI虚拟博主」
只输出 JSON，不要代码块，不要解释：
{"titles": ["标题1", "标题2"], "body": "第一行\\n第二行", "tags": ["话题1", "话题2"]}`

export function captionUserPrompt(input: { title: string; theme: string; characterName?: string | null; shots: string[] }) {
  return [
    `套图名称：${input.title}`,
    input.characterName && `人物：${input.characterName}`,
    `本组设定：${input.theme.trim()}`,
    `每张的分镜：\n${input.shots.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n')
}

const responseSchema = z.object({
  titles: z.array(z.string().trim().min(1).max(60)).min(1),
  body: z.string().trim().min(1).max(2000),
  tags: z.array(z.string().trim().min(1).max(30)).min(1),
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

export function parseCaptionResponse(text: string): Omit<SeriesCaption, 'generatedAt'> | null {
  const parsed = responseSchema.safeParse(extractJson(text))
  if (!parsed.success) return null
  return {
    titles: parsed.data.titles.slice(0, 2),
    body: parsed.data.body,
    // 模型有时自己带 #，统一去掉，复制时再加
    tags: [...new Set(parsed.data.tags.map((t) => t.replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 10),
  }
}

/** 复制到小红书用的完整文本：标题、正文、话题 */
export function formatCaption(caption: Pick<SeriesCaption, 'body' | 'tags'>, title?: string) {
  return [title, caption.body, caption.tags.map((t) => `#${t}`).join(' ')].filter(Boolean).join('\n\n')
}
