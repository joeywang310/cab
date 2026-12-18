import { Aperture } from 'lucide-react'

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-white shadow-sm">
        <Aperture size={24} strokeWidth={1.8} />
      </span>
      <div className="text-lg font-semibold tracking-wide">
        内容工坊
        <div className="text-[10px] leading-3 font-medium tracking-[.22em] opacity-65">CAB STUDIO</div>
      </div>
    </div>
  )
}
