import { Suspense } from 'react'
import { ConfirmProvider } from '@/components/confirm'
import { ImagePreviewProvider } from '@/components/image-preview'
import { Toaster } from '@/components/ui/sonner'
import { MobileNav, MobileNavFallback, SideNav, SideNavFallback } from './nav'

export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-full flex-1">
      {/* 导航要读当前路径来高亮，放进 Suspense，页面外壳仍可预渲染 */}
      <Suspense fallback={<SideNavFallback />}>
        <SideNav />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={<MobileNavFallback />}>
          <MobileNav />
        </Suspense>
        {/* 手机上留小一点的边距，桌面恢复原来的 p-8 */}
        <main className="min-w-0 flex-1 px-3 py-4 sm:p-6 md:p-8">
          <ConfirmProvider>
            <ImagePreviewProvider>{children}</ImagePreviewProvider>
          </ConfirmProvider>
        </main>
      </div>
      <Toaster position="top-center" richColors closeButton />
    </div>
  )
}
