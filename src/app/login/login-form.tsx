'use client'

import { useActionState } from 'react'
import { sendMagicLink, type LoginState } from './actions'

export function LoginForm({ linkError }: { linkError: boolean }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(sendMagicLink, {})

  if (state.sent) {
    return <p className="text-sm text-neutral-600">登录链接已发送，请到邮箱查收。</p>
  }

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input
        name="email"
        type="email"
        required
        placeholder="邮箱"
        className="input"
      />
      <button disabled={pending} className="btn-primary">
        {pending ? '发送中…' : '发送登录链接'}
      </button>
      {(state.message || linkError) && (
        <p aria-live="polite" className="text-sm text-red-600">
          {state.message ?? '登录链接无效或已过期，请重新发送'}
        </p>
      )}
    </form>
  )
}
