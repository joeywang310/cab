'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/confirm'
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
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()

  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: `删除连接器「${name}」？`,
          description: '已有的生成记录会保留，但不能再用这个连接器重试。',
          destructive: true,
        })
        if (!ok) return
        startTransition(async () => {
          const res = await deleteConnector(id)
          if (res?.error) toast.error(res.error)
        })
      }}
    >
      {pending ? '删除中…' : '删除'}
    </button>
  )
}
