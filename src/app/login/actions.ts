'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createSession, destroySession } from '@/lib/auth/session'
import { verifyPassword } from '@/lib/auth/password'

export type LoginState = { message?: string }

const schema = z.object({
  username: z.string().trim().min(1, '请填写账号').max(60),
  password: z.string().min(1, '请填写密码').max(200),
})

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({
    username: formData.get('username'),
    password: formData.get('password'),
  })
  if (!parsed.success) return { message: parsed.error.issues[0].message }

  const supabase = createClient()
  const { data: user, error } = await supabase
    .from('app_users')
    .select('id, password_hash')
    .eq('username', parsed.data.username.trim().toLowerCase())
    .maybeSingle()
  if (error) return { message: `登录失败：${error.message}` }

  // 账号不存在和密码错误给同样的提示
  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    return { message: '账号或密码不对' }
  }

  await createSession(supabase, user.id)
  redirect('/connectors')
}

export async function signOut() {
  const supabase = createClient()
  await destroySession(supabase)
  redirect('/login')
}
