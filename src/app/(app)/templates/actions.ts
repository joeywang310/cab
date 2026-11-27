'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireOwner } from '@/lib/auth'
import { getDriver } from '@/lib/connectors/drivers'
import { getResolvedConnector } from '@/lib/connectors/repo'
import { DESCRIBE_INSTRUCTION, describeSystemPrompt, parseDescribeResponse, type DescribeResult } from '@/lib/prompts/describe'
import { extractVariableNames, syncVariables } from '@/lib/prompts/template'

export type FormState = { error?: string; fieldErrors?: Record<string, string[]> }

const variableSchema = z.object({
  name: z.string().trim().min(1).max(32),
  default: z.string().trim().max(500),
  options: z.array(z.string().trim().min(1).max(200)).max(50),
})

const schema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, '请填写名称').max(100),
  description: z.string().trim().max(500),
  content: z.string().trim().min(1, '请填写提示词内容').max(8000, '提示词最多 8000 字'),
  variables: z.array(variableSchema).max(30, '变量最多 30 个'),
  tags: z.array(z.string().trim().min(1).max(20)).max(20, '标签最多 20 个'),
  note: z.string().trim().max(200),
})

function parseJson(value: FormDataEntryValue | null) {
  try {
    return JSON.parse(String(value ?? '[]'))
  } catch {
    return null
  }
}

export async function saveTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireOwner()

  const parsed = schema.safeParse({
    id: formData.get('id') || undefined,
    name: formData.get('name'),
    description: formData.get('description') ?? '',
    content: formData.get('content'),
    variables: parseJson(formData.get('variables')),
    tags: [
      ...new Set(
        String(formData.get('tags') ?? '')
          .split(/[,，\s]+/)
          .filter(Boolean),
      ),
    ],
    note: formData.get('note') ?? '',
  })
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors }

  const v = parsed.data
  // 以内容为准：去掉未引用的变量定义，补上漏掉的
  const variables = syncVariables(v.content, v.variables)
  const invalid = extractVariableNames(v.content).filter((n) => n.length > 32)
  if (invalid.length) return { fieldErrors: { content: [`变量名过长：${invalid[0]}`] } }

  const { data, error } = await supabase.rpc('save_prompt_template', {
    p_id: v.id ?? null,
    p_name: v.name,
    p_description: v.description,
    p_content: v.content,
    p_variables: variables,
    p_tags: v.tags,
    p_note: v.note,
  })
  if (error) return { error: `保存失败：${error.message}` }

  const saved = (data as { id: string }[])[0]
  redirect(`/templates/${saved.id}`)
}

export async function deleteTemplate(id: string) {
  const { supabase } = await requireOwner()
  const { error } = await supabase.from('prompt_templates').delete().eq('id', z.uuid().parse(id))
  if (error) throw new Error(`删除失败：${error.message}`)
  redirect('/templates')
}

export async function duplicateTemplate(id: string) {
  const { supabase } = await requireOwner()
  const { data: src, error: readError } = await supabase
    .from('prompt_templates')
    .select('name, description, content, variables, tags')
    .eq('id', z.uuid().parse(id))
    .single()
  if (readError) throw new Error(`复制失败：${readError.message}`)

  const { data, error } = await supabase.rpc('save_prompt_template', {
    p_id: null,
    p_name: `${src.name}（副本）`.slice(0, 100),
    p_description: src.description,
    p_content: src.content,
    p_variables: src.variables,
    p_tags: src.tags,
    p_note: '复制自其他模版',
  })
  if (error) throw new Error(`复制失败：${error.message}`)
  redirect(`/templates/${(data as { id: string }[])[0].id}`)
}

/* ---------- 根据图片生成提示词 ---------- */

// 浏览器已压缩到 1280px JPEG，一般 100–400KB；Server Action 请求体上限 1MB
const MAX_DATA_URL_LENGTH = 950_000

const describeSchema = z.object({
  connectorId: z.uuid('请选择识图连接器'),
  image: z
    .string()
    .max(MAX_DATA_URL_LENGTH, '图片太大，请换一张')
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, '图片格式不对'),
  language: z.enum(['zh', 'en']),
})

export async function describeImage(
  input: z.input<typeof describeSchema>,
): Promise<{ result?: DescribeResult; error?: string }> {
  await requireOwner()
  const parsed = describeSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const v = parsed.data

  const connector = await getResolvedConnector(v.connectorId)
  if (!connector || !connector.enabled || !connector.capabilities.includes('vision')) {
    return { error: '连接器不存在、已停用，或没有开启识图能力' }
  }
  const driver = getDriver(connector.driver)
  if (!driver.describeImage) return { error: '该连接器不支持识图' }

  try {
    const text = await driver.describeImage(connector, {
      image: v.image,
      system: describeSystemPrompt(v.language),
      instruction: DESCRIBE_INSTRUCTION,
    })
    if (!text.trim()) return { error: '模型没有返回内容，换一个识图模型试试' }
    const result = parseDescribeResponse(text)
    if (!result) return { error: '模型输出不完整，请点「重新生成」' }
    return { result }
  } catch (e) {
    return { error: `识图失败：${e instanceof Error ? e.message : String(e)}` }
  }
}
