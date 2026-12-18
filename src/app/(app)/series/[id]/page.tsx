import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { formatTime } from '@/lib/format'
import { connectorsFor, listConnectors } from '@/lib/connectors/repo'
import { getSeries } from '@/lib/series/repo'
import { listVideoJobs } from '@/lib/video/repo'
import { defaultVideoPrompt } from '@/lib/video/types'
import { SeriesWorkspace, DeleteSeriesButton } from './series-board'
import { PublishPanel } from './publish-panel'
import { SeriesCaptionPanel } from './series-caption'
import { SeriesEditor } from './series-editor'
import { VideoPanel, type VideoSourceImage } from './video-panel'

// 看板上的「重新生成」会在 after() 里调 API 出图
export const maxDuration = 300

export default function SeriesPage(props: PageProps<'/series/[id]'>) {
  return (
    <div className="max-w-6xl">
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <Content params={props.params} />
      </Suspense>
    </div>
  )
}

async function Content({ params }: { params: PageProps<'/series/[id]'>['params'] }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [series, connectors] = await Promise.all([getSeries(id), listConnectors()])
  if (!series) notFound()
  const videoJobs = await listVideoJobs(series.id, series.title)
  // 视频优先使用保存过的版本，未选片的分镜仍可使用最新图。
  const videoImages: VideoSourceImage[] = series.cells.flatMap((cell) => {
    const chosen = cell.jobs.flatMap((j) => j.assets).find((a) => series.params.finalIds?.includes(a.id))
    const asset =
      chosen ??
      cell.jobs
        .find((j) => j.status === 'succeeded' && j.assets.some((a) => a.type === 'image'))
        ?.assets.find((a) => a.type === 'image')
    return asset ? [{ assetId: asset.id, shotIndex: cell.index, thumbUrl: asset.thumbUrl }] : []
  })
  const textConnectors = connectorsFor(connectors, 'text')
  const imageConnectors = connectorsFor(connectors, 'image', { requireApi: true })

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start gap-2 sm:gap-3">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <Link href="/series" className="text-sm text-neutral-500 hover:underline">
            ← 套图
          </Link>
          <h1 className="mt-1 text-xl font-semibold">{series.title}</h1>
          <p className="mt-1 text-xs text-neutral-500">
            {[series.characterName, series.connectorName, series.params.model, formatTime(series.createdAt)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <Link
          href={`/series/new?from=${series.id}`}
          className="btn"
          title="设定、人物、出图设置和分镜都带过去，只改场景和服装"
        >
          以这套为模板新建
        </Link>
        <a href={`/api/series/${series.id}/zip`} className="btn" download>
          下载完整包
        </a>
        {series.characterId && (
          <Link href={`/characters/${series.characterId}`} className="btn">
            人物页
          </Link>
        )}
        <DeleteSeriesButton id={series.id} title={series.title} />
      </div>

      <SeriesWorkspace
        key={series.id}
        series={series}
        editor={
          <>
            <details className="card mb-6 p-4 text-sm">
              <summary className="cursor-pointer font-medium">本组设定</summary>
              <p className="mt-2 leading-relaxed whitespace-pre-wrap text-neutral-700">{series.theme}</p>
            </details>

            <SeriesEditor series={series} textConnectors={textConnectors} imageConnectors={imageConnectors} />
          </>
        }
        caption={<SeriesCaptionPanel seriesId={series.id} caption={series.caption} textConnectors={textConnectors} />}
        publish={<PublishPanel seriesId={series.id} publish={series.publish} />}
        video={
          <VideoPanel
            seriesId={series.id}
            images={videoImages}
            defaultPrompt={defaultVideoPrompt(series.theme)}
            jobs={videoJobs}
          />
        }
      />
    </>
  )
}
