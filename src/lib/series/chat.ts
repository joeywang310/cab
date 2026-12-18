/**
 * 新建套图页的「和 AI 聊」：反复沟通后确定本组设定和分镜。
 * 提示词和解析是纯函数，方便单独检查。
 */

export type ChatRole = 'user' | 'assistant'

export type ChatTurn = {
  role: ChatRole
  /** 纯文字内容；图片单独放在 images 里 */
  text: string
  /** data:image/jpeg;base64,... */
  images?: string[]
}

/** 一次请求最多带几张图、总共多大。Server Action 请求体上限 1MB */
export const CHAT_MAX_IMAGES = 2
export const CHAT_MAX_IMAGE_CHARS = 420_000
export const CHAT_MAX_TURNS = 24
export const CHAT_MAX_TEXT = 6000

export function chatSystemPrompt(context: {
  characterName?: string
  /** 已经填过的本组设定，让 AI 知道现在写到哪了 */
  theme?: string
  /** 已规划的分镜，便于在此基础上改 */
  shots?: string[]
}) {
  const lines = [
    `你是小红书人像套图的摄影指导，帮用户把一组照片拍出来。用户会反复和你聊，直到本组设定定下来。

你的目标：
1. 先问清楚关键信息（场景、服装风格、光线、想要的感觉、张数），一次最多问 2–3 个问题，别一口气列一长串
2. 用户说得模糊时给几个具体选项，例如「日式咖啡馆 / 街边咖啡车 / 家里窗边」
3. 用户发图片时，照图片拆解：画幅、摄影风格、场景、光线、色调、服装配饰。不描述长相（脸型五官发型肤色），长相由人物库统一
4. 不要写身材、身体部位、暴露或性感相关的词，生图模型的内容审核会直接拒绝
5. 每当场景等信息足够或用户提出修改时，保留其余设定，更新并给出一段可以直接用的「本组设定」，格式：单独一行以【本组设定】开头，下面是 80–160 字、按「场景：…；服装：…；光线：…；风格：…；画幅：…」输出，只写全组共用且每张不变的部分（画幅、风格、场景、光线、色调、服装），不写动作和景别
6. 如果需要分镜，单独用【分镜】开头，每行一个分镜，只写景别、机位、动作、表情、道具，20–50 字

回复要求：中文，口语一点，别用「首先/其次」这种套话，不要长篇大论，每次回复控制在 200 字以内。`,
  ]
  if (context.characterName) lines.push(`\n当前选的人物：${context.characterName}，长相由人物库负责，你只写服装、场景和风格。`)
  if (context.theme?.trim()) lines.push(`\n用户现在填的本组设定：${context.theme.trim()}`)
  if (context.shots?.length) {
    lines.push(`\n目前已规划的分镜：\n${context.shots.map((s, i) => `${i + 1}. ${s}`).join('\n')}`)
  }
  return lines.join('\n')
}

/**
 * 去掉行首的列表标记（「1. 」「1、」「- 」）。
 * 只认带分隔符的序号，「9:16 竖版」这种开头的数字不能动。
 */
function stripMarker(line: string) {
  // 模型常写成「- 3、近景」，叠了两层标记，循环去掉
  let out = line.trim()
  for (let i = 0; i < 3; i++) {
    const next = out.replace(/^(?:[-*•]|\d{1,2}\s*[.、)）])\s*/, '')
    if (next === out) break
    out = next.trim()
  }
  return out
}

/** 从 AI 的回复里取出【本组设定】那一段；没有就返回 null */
export function extractTheme(reply: string): string | null {
  const m = reply.match(/【本组设定】\s*\n?([\s\S]*?)(?=\n\s*【|\n\s*$|$)/)
  if (!m) return null
  const text = m[1]
    .split('\n')
    .map(stripMarker)
    .filter(Boolean)
    .join('，')
  return text || null
}

/** 从回复里取出【分镜】那一段，按行拆成数组 */
export function extractShots(reply: string): string[] {
  const m = reply.match(/【分镜】\s*\n([\s\S]*?)(?=\n\s*【|$)/)
  if (!m) return []
  return m[1]
    .split('\n')
    .map(stripMarker)
    .filter(Boolean)
    .slice(0, 18)
}

/** 把聊天记录压缩成纯文字，附到别处（例如让 AI 规划分镜时带上讨论结论） */
export function summarizeTurns(turns: ChatTurn[], maxChars = 2000) {
  const text = turns
    .map((t) => `${t.role === 'user' ? '用户' : 'AI'}：${t.text}${t.images?.length ? `（附 ${t.images.length} 张图）` : ''}`)
    .join('\n')
  return text.length > maxChars ? `…${text.slice(-maxChars)}` : text
}
