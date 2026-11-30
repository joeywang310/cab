'use server'

import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { z } from 'zod'
import { requireOwner } from '@/lib/auth'
import { encryptSecret } from '@/lib/crypto'
import { getDriver } from '@/lib/connectors/drivers'
import { getResolvedConnector } from '@/lib/connectors/repo'
import {
  CAPABILITIES,
  DEFAULTABLE,
  DRIVERS,
  type Capability,
  type DefaultableCapability,
  type CapabilityTestResult,
  type DriverId,
  type ResolvedConnector,
  type TestResult,
} from '@/lib/connectors/types'

export type FormState = { error?: string; fieldErrors?: Record<string, string[]> }

const optionalText = z
  .string()
  .trim()
  .transform((v) => v || undefined)
  .optional()

const httpUrl = z
  .url({ protocol: /^https?$/, error: '必须是 http(s) 地址' })
  .transform((v) => v.replace(/\/+$/, ''))

const schema = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, '请填写名称').max(64),
    driver: z.enum(DRIVERS),
    capabilities: z.array(z.enum(CAPABILITIES)).min(1, '至少选择一种能力'),
    baseUrl: z.union([z.literal('').transform(() => undefined), httpUrl]).optional(),
    apiKey: optionalText,
    website: z.union([z.literal('').transform(() => undefined), httpUrl]).optional(),
    modelText: optionalText,
    modelImage: optionalText,
    modelVideo: optionalText,
    modelVision: optionalText,
    enabled: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const driver = getDriver(v.driver)
    if (driver.requiresBaseUrl && !v.baseUrl) {
      ctx.addIssue({ code: 'custom', path: ['baseUrl'], message: '请填写 Base URL' })
    }
    // 编辑时留空表示沿用原来的 Key
    if (driver.requiresApiKey && !v.apiKey && !v.id) {
      ctx.addIssue({ code: 'custom', path: ['apiKey'], message: '请填写 API Key' })
    }
    const unsupported = v.capabilities.filter((c) => !driver.supportedCapabilities.includes(c))
    if (unsupported.length) {
      ctx.addIssue({ code: 'custom', path: ['capabilities'], message: `该驱动不支持：${unsupported.join('、')}` })
    }
  })

export async function saveConnector(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireOwner()

  const parsed = schema.safeParse({
    id: formData.get('id') || undefined,
    name: formData.get('name'),
    driver: formData.get('driver'),
    capabilities: formData.getAll('capabilities'),
    baseUrl: formData.get('baseUrl') ?? '',
    apiKey: formData.get('apiKey') ?? '',
    website: formData.get('website') ?? '',
    modelText: formData.get('modelText') ?? '',
    modelImage: formData.get('modelImage') ?? '',
    modelVideo: formData.get('modelVideo') ?? '',
    modelVision: formData.get('modelVision') ?? '',
    enabled: formData.get('enabled') === 'on',
  })
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors }
  }

  const v = parsed.data
  const driver = getDriver(v.driver)
  const models = Object.fromEntries(
    (
      [
        ['text', v.modelText],
        ['image', v.modelImage],
        ['video', v.modelVideo],
        ['vision', v.modelVision],
      ] as const
    ).filter(([cap, model]) => model && v.capabilities.includes(cap)),
  )

  const row: Record<string, unknown> = {
    name: v.name,
    driver: v.driver,
    capabilities: v.capabilities,
    base_url: driver.allowsBaseUrl ? (v.baseUrl ?? null) : null,
    models,
    config: v.driver === 'manual' && v.website ? { website: v.website } : {},
    enabled: v.enabled,
  }
  if (!driver.requiresApiKey) {
    row.api_key_enc = null
    row.api_key_last4 = null
  } else if (v.apiKey) {
    row.api_key_enc = encryptSecret(v.apiKey)
    row.api_key_last4 = v.apiKey.slice(-4)
  }

  const { error } = v.id
    ? await supabase.from('ai_connectors').update(row).eq('id', v.id)
    : await supabase.from('ai_connectors').insert(row)
  if (error) return { error: `保存失败：${error.message}` }

  redirect('/connectors')
}

/**
 * 删除连接器。生成记录里的 connector_id 会被置空，但保留了当时的连接器名称，历史不受影响。
 * 失败时返回错误信息而不是抛出，免得页面进错误页。
 */
export async function deleteConnector(id: string): Promise<{ error?: string }> {
  const { supabase } = await requireOwner()
  const parsed = z.uuid().safeParse(id)
  if (!parsed.success) return { error: '连接器 ID 无效' }

  const { error } = await supabase.from('ai_connectors').delete().eq('id', parsed.data)
  if (error) return { error: `删除失败：${error.message}` }
  redirect('/connectors')
}

export async function setConnectorEnabled(id: string, enabled: boolean) {
  const { supabase } = await requireOwner()
  const { error } = await supabase
    .from('ai_connectors')
    .update({ enabled })
    .eq('id', z.uuid().parse(id))
  if (error) throw new Error(`更新失败：${error.message}`)
  refresh()
}

/** 设为 / 取消某项能力的默认连接器。同一能力只会有一个默认，切换在数据库里一个事务完成 */
export async function setDefaultConnector(id: string, capability: DefaultableCapability, on: boolean) {
  const { supabase } = await requireOwner()
  const cid = z.uuid().parse(id)
  const cap = z.enum(DEFAULTABLE).parse(capability)

  if (on) {
    const { data, error } = await supabase
      .from('ai_connectors')
      .select('enabled, capabilities')
      .eq('id', cid)
      .single()
    if (error) throw new Error(`读取连接器失败：${error.message}`)
    if (!data.enabled) throw new Error('已停用的连接器不能设为默认，先启用它')
    if (!(data.capabilities as string[]).includes(cap)) throw new Error('这个连接器没有开启这项能力')
  }

  const { error } = await supabase.rpc('set_default_connector', { p_id: cid, p_capability: cap, p_on: on })
  if (error) {
    if (/set_default_connector|function .* does not exist|PGRST202/i.test(error.message)) {
      throw new Error('数据库还没执行迁移 0014_connector_defaults.sql')
    }
    throw new Error(`设置默认失败：${error.message}`)
  }
  refresh()
}

export async function testConnector(id: string): Promise<TestResult> {
  const connector = await getResolvedConnector(z.uuid().parse(id))
  if (!connector) return { ok: false, message: '连接器不存在' }
  return getDriver(connector.driver).test(connector)
}

/* ---------- 模型列表与单项能力测试 ---------- */

/**
 * 允许用表单里还没保存的值测试：baseUrl / apiKey 传了就用传的，
 * 没传就用已保存的（编辑时留空表示沿用）。
 */
const draftSchema = z.object({
  connectorId: z.uuid().optional(),
  driver: z.enum(DRIVERS),
  baseUrl: z.union([z.literal('').transform(() => undefined), httpUrl]).optional(),
  apiKey: z.string().trim().max(500).optional(),
})

type Draft = z.input<typeof draftSchema>

async function resolveForTest(draft: Draft): Promise<{ connector: ResolvedConnector; driver: DriverId }> {
  const parsed = draftSchema.parse(draft)
  const stored = parsed.connectorId ? await getResolvedConnector(parsed.connectorId) : null
  const driver = stored?.driver ?? parsed.driver

  return {
    driver,
    connector: {
      id: stored?.id ?? 'draft',
      name: stored?.name ?? '新连接器',
      driver,
      capabilities: stored?.capabilities ?? [],
      baseUrl: parsed.baseUrl ?? stored?.baseUrl ?? null,
      apiKeyLast4: stored?.apiKeyLast4 ?? null,
      models: stored?.models ?? {},
      config: stored?.config ?? {},
      enabled: true,
      defaultFor: stored?.defaultFor ?? [],
      createdAt: stored?.createdAt ?? '',
      updatedAt: stored?.updatedAt ?? '',
      apiKey: parsed.apiKey || stored?.apiKey || null,
    },
  }
}

export async function fetchModels(draft: Draft): Promise<{ models?: string[]; error?: string }> {
  await requireOwner()
  try {
    const { connector, driver } = await resolveForTest(draft)
    const impl = getDriver(driver)
    if (impl.requiresBaseUrl && !connector.baseUrl) return { error: '先填写 Base URL' }
    if (!impl.listModels) return { error: '该驱动不支持拉取模型列表' }
    if (impl.requiresApiKey && !connector.apiKey) return { error: '先填写 API Key' }
    return { models: await impl.listModels(connector) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

const capabilitySchema = draftSchema.extend({
  capability: z.enum(CAPABILITIES),
  model: z.string().trim().max(100).optional(),
  mode: z.enum(['generate', 'edit']).optional(),
})

export async function testCapability(
  input: z.input<typeof capabilitySchema>,
): Promise<CapabilityTestResult> {
  await requireOwner()
  const parsed = capabilitySchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message }

  try {
    const { connector, driver } = await resolveForTest(parsed.data)
    const impl = getDriver(driver)
    if (!impl.testCapability) return { ok: false, message: '该驱动不支持能力测试' }
    if (impl.requiresApiKey && !connector.apiKey) return { ok: false, message: '先填写 API Key' }
    if (impl.requiresBaseUrl && !connector.baseUrl) return { ok: false, message: '先填写 Base URL' }
    return await impl.testCapability(connector, {
      capability: parsed.data.capability as Capability,
      model: parsed.data.model,
      mode: parsed.data.mode,
    })
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}
