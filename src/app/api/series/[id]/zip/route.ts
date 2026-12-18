import { MAX_SHOTS } from '@/lib/series/plan'
import { getSeriesZipSource, seriesReadme } from '@/lib/series/repo'
import { getObjectStream } from '@/lib/storage/r2'
import { safeFileName, zipStream, type ZipStreamEntry } from '@/lib/zip'

// 文件多、有视频时要传一会儿；流式输出，函数在传完之前一直在跑
export const maxDuration = 300

/**
 * 一键打包下载：套图的所有文件。
 * 每个分镜最新的结果、重新生成过的历史结果、已完成的视频，再加一份设定和分镜的说明。
 * 边从 R2 读边往外写，不在内存里攒整个包。
 */
export async function GET(req: Request, ctx: RouteContext<'/api/series/[id]/zip'>) {
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('套图不存在', { status: 404 })

  const ids = new URL(req.url).searchParams.get('finals')?.split(',')
  if (ids && (ids.length > MAX_SHOTS || ids.some(x => !/^[0-9a-f-]{36}$/i.test(x)))) {
    return new Response('成片列表无效', { status: 400 })
  }
  const source = await getSeriesZipSource(id, ids)
  if (ids && !source) return new Response('选片已失效，请刷新后重新选择', { status: 409 })
  if (!source) return new Response('套图不存在', { status: 404 })
  if (!source.files.length) return new Response('这组套图还没有生成图片', { status: 409 })

  const entries: ZipStreamEntry[] = source.files.map(f => ({
    name: f.path, open: () => getObjectStream(f.r2Key),
  }))
  if (!ids) {
    const readme = new TextEncoder().encode(seriesReadme(source))
    entries.push({
      name: '本组设定和分镜.txt',
      open: async () => new Blob([readme]).stream(),
    })
  }

  const filename = `${safeFileName(source.title, '套图')}.zip`
  return new Response(zipStream(entries), {
    headers: {
      'Content-Type': 'application/zip',
      // 中文文件名要按 RFC 5987 编码，不然浏览器会存成乱码
      'Content-Disposition': `attachment; filename="series-${id.slice(0, 8)}.zip"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
      // 告诉页面里面有什么，排查时用
      'X-Zip-Images': String(source.imageCount),
      'X-Zip-Videos': String(source.videoCount),
    },
  })
}
