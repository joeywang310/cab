import 'server-only'
import { requireOwner } from '@/lib/auth'
import { decryptSecret } from '@/lib/crypto'
import { getDriver } from './drivers'
import { CAPABILITIES, DEFAULTABLE } from './types'
import type { Capability, Connector, DefaultableCapability, ResolvedConnector } from './types'

const PUBLIC_COLUMNS =
  'id, name, driver, capabilities, base_url, api_key_last4, models, config, enabled, default_for, created_at, updated_at'

type Row = {
  id: string
  name: string
  driver: Connector['driver']
  capabilities: Connector['capabilities']
  base_url: string | null
  api_key_last4: string | null
  models: Connector['models']
  config: Connector['config']
  enabled: boolean
  default_for: string[] | null
  created_at: string
  updated_at: string
}

function toConnector(row: Row): Connector {
  return {
    id: row.id,
    name: row.name,
    driver: row.driver,
    // 早期版本存过已废弃的能力名，读的时候丢掉
    capabilities: row.capabilities.filter((c): c is Connector['capabilities'][number] =>
      (CAPABILITIES as readonly string[]).includes(c),
    ),
    baseUrl: row.base_url,
    apiKeyLast4: row.api_key_last4,
    models: row.models ?? {},
    config: row.config ?? {},
    enabled: row.enabled,
    defaultFor: (row.default_for ?? []).filter((c): c is DefaultableCapability =>
      (DEFAULTABLE as readonly string[]).includes(c),
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listConnectors(): Promise<Connector[]> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('ai_connectors')
    .select(PUBLIC_COLUMNS)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data as Row[]).map(toConnector)
}

export async function getConnector(id: string): Promise<Connector | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('ai_connectors')
    .select(PUBLIC_COLUMNS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? toConnector(data as Row) : null
}

/** 带解密后的 API Key，只能在服务端调用驱动时使用，不要传给客户端 */
export async function getResolvedConnector(id: string): Promise<ResolvedConnector | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('ai_connectors')
    .select(`${PUBLIC_COLUMNS}, api_key_enc`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const { api_key_enc, ...row } = data as Row & { api_key_enc: string | null }
  return { ...toConnector(row), apiKey: api_key_enc ? decryptSecret(api_key_enc) : null }
}

/** 每项能力需要驱动实现的方法：手动连接器没有 API，不能用来识图、写文案 */
const NEEDS: Record<DefaultableCapability, 'generateImage' | 'describeImage' | 'generateText' | null> = {
  // 出图允许手动连接器（单张生成要用），套图那边自己再按 generateImage 过滤
  image: null,
  vision: 'describeImage',
  text: 'generateText',
}

/**
 * 页面下拉框用的连接器列表：只留启用的、开了这项能力的，默认的排第一个。
 * 下拉框都用 useState(list[0]?.id) 预选，排好序就自动选中默认。
 */
export function connectorsFor(
  connectors: Connector[],
  capability: DefaultableCapability,
  options: { requireApi?: boolean } = {},
): Connector[] {
  const method = options.requireApi && capability === 'image' ? 'generateImage' : NEEDS[capability]
  return connectors
    .filter((c) => c.enabled && c.capabilities.includes(capability as Capability))
    .filter((c) => !method || Boolean(getDriver(c.driver)[method]))
    .sort((a, b) => Number(b.defaultFor.includes(capability)) - Number(a.defaultFor.includes(capability)))
}
