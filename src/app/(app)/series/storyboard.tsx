import { useRef } from 'react'
import { ArrowUp, ArrowDown, Copy, GripVertical, Lock, LockOpen, Trash2, WandSparkles } from 'lucide-react'
import { MAX_SHOTS, MIN_SHOTS } from '@/lib/series/plan'
import type { Frame } from './draft'

export function Storyboard({
  frames,
  replace,
  edit,
  retry,
  canPlan,
}: {
  frames: Frame[]
  replace: (frames: Frame[]) => void
  edit: (frames: Frame[]) => void
  retry: (index: number) => void
  canPlan: boolean
}) {
  const drag = useRef<number | null>(null)
  function move(i: number, to: number) {
    if (to < 0 || to >= frames.length || i === to) return
    const next = frames.slice()
    next.splice(to, 0, ...next.splice(i, 1))
    replace(next)
  }
  return (
    <ol className="grid gap-3">
      {frames.map(({ shot, locked }, i) => {
        const set = (value: Frame) => edit(frames.map((f, j) => (i === j ? value : f)))
        const icon = 'rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30'
        return (
          <li
            className="card p-3 sm:p-4"
            key={i}
            onDragOver={(e) => {
              if (drag.current !== null) e.preventDefault()
            }}
            onDrop={(e) => {
              if (drag.current !== null) {
                e.preventDefault()
                move(drag.current, i)
                drag.current = null
              }
            }}
          >
            <div className="mb-2 flex flex-wrap items-center gap-0.5">
              <span
                draggable
                onDragStart={(e) => {
                  drag.current = i
                  e.dataTransfer.setData('text/plain', String(i + 1))
                }}
                onDragEnd={() => {
                  drag.current = null
                }}
                className="cursor-grab text-neutral-400"
                title="拖动排序"
              >
                <GripVertical size={16} />
              </span>
              <strong className="mr-auto text-sm text-primary">
                {String(i + 1).padStart(2, '0')} {i === 0 && '· 封面'}
              </strong>
              <button className={icon} title="上移" disabled={i === 0} onClick={() => move(i, i - 1)}>
                <ArrowUp size={15} />
              </button>
              <button className={icon} title="下移" disabled={i === frames.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDown size={15} />
              </button>
              <button
                className={icon}
                title="复制分镜"
                disabled={frames.length >= MAX_SHOTS}
                onClick={() => replace([...frames.slice(0, i + 1), { shot, locked: false }, ...frames.slice(i + 1)])}
              >
                <Copy size={15} />
              </button>
              <button
                className={icon}
                title="删除分镜"
                disabled={locked || frames.length <= MIN_SHOTS}
                onClick={() => replace(frames.filter((_, j) => i !== j))}
              >
                <Trash2 size={15} />
              </button>
            </div>
            <textarea
              className="input leading-relaxed"
              aria-label={`分镜 ${i + 1}`}
              value={shot}
              rows={2}
              maxLength={500}
              disabled={locked}
              placeholder="写下景别、动作或表情…"
              onChange={(e) => set({ shot: e.target.value, locked })}
            />
            <div className="mt-1 flex items-center justify-between text-xs">
              <button
                className="flex items-center gap-1 py-1 text-neutral-600 aria-pressed:text-primary disabled:opacity-40"
                aria-pressed={locked}
                disabled={!shot.trim()}
                onClick={() => set({ shot, locked: !locked })}
              >
                {locked ? <Lock size={14} /> : <LockOpen size={14} />}
                {locked ? '已锁定 · 解锁' : '锁定分镜'}
              </button>
              {canPlan && (
                <button
                  disabled={locked}
                  className="flex items-center gap-1 py-1 text-primary disabled:opacity-40"
                  onClick={() => retry(i)}
                >
                  <WandSparkles size={14} /> AI 换一个
                </button>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
