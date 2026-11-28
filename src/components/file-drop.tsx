'use client'

import { useRef, useState, type ReactNode } from 'react'
import { UPLOAD_MIME_TYPES } from '@/lib/generation/types'
import { cn } from '@/lib/utils'

/**
 * 选图区：点击、拖入、粘贴三种方式选文件。只负责拿到文件，上传和校验由调用方处理。
 * 外观完全由 className 和 children 决定，方便放进不同大小的位置。
 */
export function FileDrop({
  onFiles,
  multiple = false,
  disabled = false,
  accept = UPLOAD_MIME_TYPES,
  className,
  children,
}: {
  onFiles: (files: File[]) => void
  multiple?: boolean
  disabled?: boolean
  accept?: readonly string[]
  className?: string
  /** 区域里显示的内容；可以是函数，拿到是否正在拖拽 */
  children: ReactNode | ((state: { dragging: boolean }) => ReactNode)
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  function take(list: FileList | File[] | null | undefined) {
    if (disabled || !list) return
    const files = Array.from(list)
    if (!files.length) return
    onFiles(multiple ? files : files.slice(0, 1))
  }

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          inputRef.current?.click()
        }
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        take(e.dataTransfer.files)
      }}
      onPaste={(e) => take(e.clipboardData.files)}
      className={cn(
        'cursor-pointer rounded-md border-2 border-dashed outline-none focus-visible:ring-2 focus-visible:ring-ring',
        dragging ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-300 text-neutral-500 hover:border-neutral-400',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      {typeof children === 'function' ? children({ dragging }) : children}
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept.join(',')}
        className="hidden"
        // 点到隐藏的 input 时别再冒泡触发外层的 click
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          take(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
}
