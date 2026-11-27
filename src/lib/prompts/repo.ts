import 'server-only'
import { requireOwner } from '@/lib/auth'
import type { PromptTemplate, TemplateVariable, TemplateVersion } from './template'

const COLUMNS = 'id, name, description, content, variables, tags, current_version, created_at, updated_at'

type Row = {
  id: string
  name: string
  description: string
  content: string
  variables: TemplateVariable[]
  tags: string[]
  current_version: number
  created_at: string
  updated_at: string
}

function toTemplate(row: Row): PromptTemplate {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    content: row.content,
    variables: row.variables ?? [],
    tags: row.tags ?? [],
    currentVersion: row.current_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// PostgREST 过滤语法里有特殊含义的字符，搜索词里去掉
function sanitizeSearch(q: string) {
  return q.replace(/[,()*%\\]/g, ' ').trim()
}

export async function listTemplates(filter: { q?: string; tag?: string } = {}): Promise<PromptTemplate[]> {
  const { supabase } = await requireOwner()
  let query = supabase.from('prompt_templates').select(COLUMNS).order('updated_at', { ascending: false })

  const q = filter.q ? sanitizeSearch(filter.q) : ''
  if (q) query = query.or(`name.ilike.*${q}*,content.ilike.*${q}*,description.ilike.*${q}*`)
  if (filter.tag) query = query.contains('tags', [filter.tag])

  const { data, error } = await query
  if (error) throw error
  return (data as Row[]).map(toTemplate)
}

export async function listAllTags(): Promise<string[]> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase.from('prompt_templates').select('tags')
  if (error) throw error
  return [...new Set((data as { tags: string[] }[]).flatMap((r) => r.tags))].sort((a, b) =>
    a.localeCompare(b, 'zh-CN'),
  )
}

export async function getTemplate(id: string): Promise<PromptTemplate | null> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase.from('prompt_templates').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? toTemplate(data as Row) : null
}

export async function listVersions(templateId: string): Promise<TemplateVersion[]> {
  const { supabase } = await requireOwner()
  const { data, error } = await supabase
    .from('prompt_template_versions')
    .select('version, content, variables, note, created_at')
    .eq('template_id', templateId)
    .order('version', { ascending: false })
  if (error) throw error
  return (data as { version: number; content: string; variables: TemplateVariable[]; note: string; created_at: string }[]).map(
    (r) => ({ version: r.version, content: r.content, variables: r.variables ?? [], note: r.note, createdAt: r.created_at }),
  )
}
