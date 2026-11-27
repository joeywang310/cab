/** 模版提示词的纯逻辑，前后端共用 */

export type TemplateVariable = {
  name: string
  default: string
  /** 可选值，为空表示自由输入 */
  options: string[]
}

export type PromptTemplate = {
  id: string
  name: string
  description: string
  content: string
  variables: TemplateVariable[]
  tags: string[]
  currentVersion: number
  createdAt: string
  updatedAt: string
}

export type TemplateVersion = {
  version: number
  content: string
  variables: TemplateVariable[]
  note: string
  createdAt: string
}

// {{变量名}}，变量名允许中文，不允许空白和花括号
const VARIABLE_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g

/** 按出现顺序返回内容里引用的变量名（去重） */
export function extractVariableNames(content: string): string[] {
  return [...new Set(Array.from(content.matchAll(VARIABLE_PATTERN), (m) => m[1]))]
}

/**
 * 以内容为准同步变量定义：保留已有定义，补上新出现的变量，去掉不再引用的变量。
 */
export function syncVariables(content: string, current: TemplateVariable[]): TemplateVariable[] {
  const byName = new Map(current.map((v) => [v.name, v]))
  return extractVariableNames(content).map((name) => byName.get(name) ?? { name, default: '', options: [] })
}

/**
 * 代入变量值。未提供的值用默认值，默认值也为空时保留原样的 {{变量名}}，方便发现漏填。
 */
export function renderTemplate(
  content: string,
  variables: TemplateVariable[],
  values: Record<string, string> = {},
): string {
  const defaults = new Map(variables.map((v) => [v.name, v.default]))
  return content.replace(VARIABLE_PATTERN, (match, name: string) => {
    const value = values[name]?.trim() || defaults.get(name)?.trim()
    return value || match
  })
}

/** 渲染结果里仍未填写的变量 */
export function missingVariables(rendered: string): string[] {
  return extractVariableNames(rendered)
}
