'use client'

import { useTransition } from 'react'
import { deleteConnector } from './actions'

export function DeleteConnectorButton({
  id,
  name,
  className = 'btn-danger',
}: {
  id: string
  name: string
  className?: string
}) {
  const [pending, startTransition] = useTransition()

  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={() => {
        if (!confirm(`删除连接器「${name}」？\n\n已有的生成记录会保留，但不能再用这个连接器重试。`)) return
        startTransition(async () => {
          const res = await deleteConnector(id)
          if (res?.error) alert(res.error)
        })
      }}
    >
      {pending ? '删除中…' : '删除'}
    </button>
  )
}
