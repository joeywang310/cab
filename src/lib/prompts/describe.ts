import { z } from 'zod'
import { syncVariables, type TemplateVariable } from './template'

export type DescribeLanguage = 'zh' | 'en'

export type DescribeResult = {
  name: string
  /** 适用场景、画面特点，填到模版的「说明」 */
  description: string
  /** 可以直接拿去生成的完整提示词 */
  prompt: string
  /** 同一提示词，可替换的部分换成 {{变量}} */
  template: string
  variables: TemplateVariable[]
  tags: string[]
}

const LANGUAGE_RULES: Record<DescribeLanguage, string> = {
  zh: '提示词用中文书写。',
  en: 'prompt 和 template 用英文书写（英文提示词在多数生图模型上效果更稳定），name、tags 和变量名用中文。',
}

export function describeSystemPrompt(language: DescribeLanguage) {
  return `你是 AI 生图提示词专家。根据用户给的图片，写出能复现这张图的生图提示词。

要求：
- 依次覆盖：主体（人物/物品的外观、服装、动作、表情）、场景与背景、构图与景别、镜头视角、光线、色调、画面风格、画质关键词、画幅比例
- 只描述画面里看得见的内容，不要猜测品牌、真人身份
- 用逗号分隔的短语，不写完整句子，200 字以内
- ${LANGUAGE_RULES[language]}

同时输出一个模版版本：把最可能替换的 2–4 个部分（通常是主体、场景、风格、配色）换成 {{变量名}}，变量名用 2–4 个汉字，例如 {{主体}}、{{场景}}。其他部分保持不变。

再写一句 20–60 字的说明：这个模版适合什么场景、画面有什么特点，例如「小红书穿搭封面，日系街拍风格，适合秋冬单品展示」。

只输出 JSON，不要代码块，不要解释：
{"name": "6–12 字的模版名称", "description": "一句话说明", "prompt": "完整提示词", "template": "带变量的提示词", "variables": [{"name": "主体", "default": "图中对应的原始描述"}], "tags": ["2–4 个分类标签"]}`
}

export const DESCRIBE_INSTRUCTION = '为这张图写生图提示词，按要求输出 JSON。'

const responseSchema = z.object({
  name: z.string().trim().max(100).catch(''),
  description: z.string().trim().max(500).catch(''),
  prompt: z.string().trim().min(1).max(8000),
  template: z.string().trim().max(8000).catch(''),
  variables: z
    .array(z.object({ name: z.string().trim().min(1).max(32), default: z.string().trim().max(500).catch('') }))
    .max(30)
    .catch([]),
  tags: z.array(z.string().trim().min(1).max(20)).max(10).catch([]),
})

/** 从模型输出里取出 JSON。模型有时会包代码块或在前后加话 */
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

/**
 * 解析模型输出。模型没按 JSON 输出、直接给了一段提示词时，把整段文字当作提示词；
 * 看起来是 JSON 但不完整（被截断）时返回 null，让用户重试。
 */
export function parseDescribeResponse(text: string): DescribeResult | null {
  const parsed = responseSchema.safeParse(extractJson(text))
  if (!parsed.success) {
    if (/[{"]\s*"?prompt"?\s*:/.test(text) || text.trim().startsWith('{')) return null
    const prompt = text.trim().slice(0, 8000)
    return { name: '', description: '', prompt, template: prompt, variables: [], tags: [] }
  }

  const r = parsed.data
  const template = r.template || r.prompt
  const defaults = r.variables.map((v) => ({ name: v.name, default: v.default, options: [] }))
  return {
    name: r.name,
    description: r.description,
    prompt: r.prompt,
    template,
    // 以模版内容为准：丢掉模型列了但没用上的变量，补上用了但没列的
    variables: syncVariables(template, defaults),
    tags: [...new Set(r.tags)],
  }
}
