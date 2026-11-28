'use client'

import { useTransition } from 'react'
import { useConfirm } from '@/components/confirm'
import { deleteCharacter } from '../actions'

export function DeleteCharacterButton({ id, name }: { id: string; name: string }) {
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      className="btn-danger"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: `删除人物「${name}」？`,
          description: '参考照会一起删掉，已经生成的图片不受影响。',
          destructive: true,
        })
        if (!ok) return
        startTransition(async () => {
          await deleteCharacter(id)
        })
      }}
    >
      {pending ? '删除中…' : '删除人物'}
    </button>
  )
}
