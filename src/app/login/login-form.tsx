'use client'

import { useActionState } from 'react'
import { signInWithPassword, type LoginState } from './actions'

export function LoginForm() {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(signInWithPassword, {})

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input
        name="identifier"
        autoComplete="username"
        required
        placeholder="账号"
        className="input"
        aria-label="账号"
      />
      <input
        name="password"
        type="password"
        autoComplete="current-password"
        required
        placeholder="密码"
        className="input"
        aria-label="密码"
      />
      <button disabled={pending} className="btn-primary">
        {pending ? '登录中…' : '登录'}
      </button>
      {state.message && (
        <p aria-live="polite" className="text-sm text-red-600">
          {state.message}
        </p>
      )}
      <p className="text-xs text-neutral-400">
        账号填 OWNER_EMAIL 的邮箱，或者 @ 前面那部分。密码在 Supabase 后台的用户里设置
      </p>
    </form>
  )
}
