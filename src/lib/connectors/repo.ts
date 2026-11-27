import 'server-only'
import { requireOwner } from '@/lib/auth'
import { decryptSecret } from '@/lib/crypto'
import { CAPABILITIES } from './types'
import type { Connector, ResolvedConnector } from './types'

const PUBLIC_COLUMNS =
  'id, name, driver, capabilities, base_url, api_key_last4, models, config, enabled, created_at, updated_at'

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
