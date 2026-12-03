'use client'

import { Menu, X } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { signOut } from '@/app/login/actions'
import { MaskToggle } from '@/components/masked-image'
import { cn } from '@/lib/utils'

const NAV = [
  { href: '/generate', label: '生成图片' },
  { href: '/generate/history', label: '生成记录' },
  { href: '/gallery', label: '图库' },
  { href: '/characters', label: '人物' },
  { href: '/series', label: '套图' },
  { href: '/templates', label: '模版提示词' },
  { href: '/connectors', label: 'AI 连接器' },
] as const

/** 当前页面属于哪一项：取能匹配上的最长前缀，「生成记录」不会把「生成图片」也点亮 */
function activeHref(pathname: string) {
  return NAV.map((n) => n.href)
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0]
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()
  const active = activeHref(pathname)
  return (
    <>
      <nav className="flex flex-1 flex-col gap-1">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              'rounded-md px-3 py-2 text-sm hover:bg-neutral-100',
              item.href === active ? 'bg-neutral-100 font-medium text-neutral-900' : 'text-neutral-700',
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <MaskToggle />
      <Link
        href="/account"
        onClick={onNavigate}
        className={cn(
          'mt-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100',
          pathname.startsWith('/account') ? 'bg-neutral-100 text-neutral-900' : 'text-neutral-500',
        )}
      >
        账号
      </Link>
      <form action={signOut}>
        <button className="w-full rounded-md px-3 py-2 text-left text-sm text-neutral-500 hover:bg-neutral-100">
          退出登录
        </button>
      </form>
    </>
  )
}

/** 读到路径之前先占好位置，避免页面跳动 */
export function SideNavFallback() {
  return <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 border-r border-neutral-200 bg-white md:block" />
}

export function MobileNavFallback() {
  return <header className="sticky top-0 z-30 h-12 border-b border-neutral-200 bg-white md:hidden" />
}

/** 桌面端：左侧固定侧边栏 */
export function SideNav() {
  return (
    <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col overflow-y-auto border-r border-neutral-200 bg-white p-4 md:flex">
      <div className="mb-6 text-base font-semibold">内容工坊</div>
      <NavLinks />
    </aside>
  )
}

/** 手机端：顶部栏 + 左侧滑出的菜单 */
export function MobileNav() {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const current = NAV.find((n) => n.href === activeHref(pathname))?.label ?? (pathname.startsWith('/account') ? '账号' : '')

  // 菜单打开时锁住页面滚动
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <>
      <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-neutral-200 bg-white/95 px-3 backdrop-blur md:hidden">
        <button
          type="button"
          aria-label="打开菜单"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="-ml-1 flex h-9 w-9 items-center justify-center rounded-md hover:bg-neutral-100"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold">内容工坊</span>
        {current && <span className="truncate text-sm text-neutral-500">· {current}</span>}
      </header>

      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="关闭菜单"
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-64 max-w-[80vw] flex-col overflow-y-auto bg-white p-4 shadow-xl">
            <div className="mb-6 flex items-center justify-between">
              <span className="text-base font-semibold">内容工坊</span>
              <button
                type="button"
                aria-label="关闭菜单"
                onClick={() => setOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <NavLinks onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
    </>
  )
}
