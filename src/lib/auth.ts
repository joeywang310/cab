import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { readSession } from '@/lib/auth/session'

/**
 * 校验当前请求的登录状态。每个 Server Action 和数据读取都要先调用它，
 * proxy.ts 的跳转只是体验优化，不能当作授权。
 * React cache 让同一次渲染里的多次调用只查一次会话。
 */
export const requireOwner = cache(async () => {
  // 会话判断依赖 cookie 和当前时间，必须在真实请求中执行
  await connection()
  const supabase = createClient()
  const session = await readSession(supabase)

  if (!session) redirect('/login')

  return { supabase, userId: session.userId, username: session.username }
})
