'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'

export type LoginState = { message?: string }

/**
 * 账号可以是完整邮箱，也可以是邮箱 @ 前面那部分（当成用户名用）。
 * 单用户系统，只有 OWNER_EMAIL 这一个账号存在。
 */
function resolveLoginEmail(identifier: string): string | null {
  const owner = env().OWNER_EMAIL.toLowerCase()
  const value = identifier.trim().toLowerCase()
  if (value === owner) return owner
  const username = owner.slice(0, owner.indexOf('@'))
  if (username && !value.includes('@') && value === username) return owner
  return null
}

const schema = z.object({
  identifier: z.string().trim().min(1, '请填写账号').max(200),
  password: z.string().min(1, '请填写密码').max(200),
})

export async function signInWithPassword(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({
    identifier: formData.get('identifier'),
    password: formData.get('password'),
  })
  if (!parsed.success) return { message: parsed.error.issues[0].message }

  const email = resolveLoginEmail(parsed.data.identifier)
  // 账号不存在和密码错误给同样的提示，不暴露哪个账号可用
  if (!email) return { message: '账号或密码不对' }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password: parsed.data.password })
  if (error) {
    if (error.message.toLowerCase().includes('email not confirmed')) {
      return { message: '这个账号还没确认，去 Supabase 后台 Authentication → Users 里确认一下' }
    }
    return { message: '账号或密码不对' }
  }

  redirect('/connectors')
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
