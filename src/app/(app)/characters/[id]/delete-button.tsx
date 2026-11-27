'use client'

import { useTransition } from 'react'
import { deleteCharacter } from '../actions'

export function DeleteCharacterButton({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      className="btn-danger"
      disabled={pending}
      onClick={() => {
        if (!confirm(`删除人物「${name}」？参考照会一起删掉，已生成的图片不受影响`)) return
        startTransition(async () => {
          await deleteCharacter(id)
        })
      }}
    >
      {pending ? '删除中…' : '删除人物'}
    </button>
  )
}
