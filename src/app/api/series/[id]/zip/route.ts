import { getSeriesZipSource } from '@/lib/series/repo'
import { getObjectBytes } from '@/lib/storage/r2'
import { makeZip } from '@/lib/zip'

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** 一键打包下载：每个分镜取最新一张图，按序号命名 */
export async function GET(_req: Request, ctx: RouteContext<'/api/series/[id]/zip'>) {
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('套图不存在', { status: 404 })

  const source = await getSeriesZipSource(id)
  if (!source) return new Response('套图不存在', { status: 404 })
  if (!source.entries.length) return new Response('这组套图还没有生成图片', { status: 409 })

  const entries = await Promise.all(
    source.entries.map(async (e) => {
      const ext = EXT[e.mimeType] ?? 'png'
      const name = `${String(e.shotIndex).padStart(2, '0')}${e.shotIndex === 1 ? '-封面' : ''}.${ext}`
      return { name, data: await getObjectBytes(e.r2Key) }
    }),
  )

  const zip = makeZip(entries)
  const filename = `${source.title.replace(/[\\/:*?"<>|]/g, '_') || '套图'}.zip`

  return new Response(Buffer.from(zip), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(zip.byteLength),
      // 中文文件名要按 RFC 5987 编码，不然浏览器会存成乱码
      'Content-Disposition': `attachment; filename="series-${id.slice(0, 8)}.zip"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
    },
  })
}
