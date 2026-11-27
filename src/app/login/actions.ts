'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'

export type LoginState = { message?: string; sent?: boolean }

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = z.email().safeParse(formData.get('email'))
  if (!parsed.success) return { message: '邮箱格式不对' }

  const email = parsed.data.toLowerCase()
  // 单用户：其他邮箱一律返回同样的提示，不暴露哪个邮箱可用
  if (email !== env().OWNER_EMAIL.toLowerCase()) {
    return { sent: true }
  }

  const origin = (await headers()).get('origin')
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  })

  if (error) return { message: `发送失败：${error.message}` }
  return { sent: true }
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
