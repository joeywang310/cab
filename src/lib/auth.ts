import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'

/**
 * 校验当前请求的用户。每个 Server Action 和数据读取都要先调用它，
 * proxy.ts 的跳转只是体验优化，不能当作授权。
 * React cache 让同一次渲染里的多次调用只校验一次。
 */
export const requireOwner = cache(async () => {
  // getClaims() 内部用 Date.now() 判断过期，必须在真实请求中执行，不能参与预渲染
  await connection()
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const email = data?.claims?.email

  if (!data?.claims || email?.toLowerCase() !== env().OWNER_EMAIL.toLowerCase()) {
    redirect('/login')
  }

  return { supabase, userId: data.claims.sub }
})
