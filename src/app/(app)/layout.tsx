import Link from 'next/link'
import { signOut } from '@/app/login/actions'
import { ConfirmProvider } from '@/components/confirm'
import { ImagePreviewProvider } from '@/components/image-preview'
import { MaskToggle } from '@/components/masked-image'
import { Toaster } from '@/components/ui/sonner'

const NAV = [
  { href: '/generate', label: '生成图片' },
  { href: '/generate/history', label: '生成记录' },
  { href: '/gallery', label: '图库' },
  { href: '/characters', label: '人物' },
  { href: '/series', label: '套图' },
  { href: '/templates', label: '模版提示词' },
  { href: '/connectors', label: 'AI 连接器' },
] as const

export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-full flex-1">
      <aside className="flex w-52 shrink-0 flex-col border-r border-neutral-200 bg-white p-4">
        <div className="mb-6 text-base font-semibold">内容工坊</div>
        <nav className="flex flex-1 flex-col gap-1">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-100"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <MaskToggle />
        <Link
          href="/account"
          className="mt-2 rounded-md px-3 py-2 text-sm text-neutral-500 hover:bg-neutral-100"
        >
          账号
        </Link>
        <form action={signOut}>
          <button className="w-full rounded-md px-3 py-2 text-left text-sm text-neutral-500 hover:bg-neutral-100">
            退出登录
          </button>
        </form>
      </aside>
      <main className="flex-1 p-8">
        <ConfirmProvider>
          <ImagePreviewProvider>{children}</ImagePreviewProvider>
        </ConfirmProvider>
        <Toaster position="top-center" richColors closeButton />
      </main>
    </div>
  )
}
