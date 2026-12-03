import Link from 'next/link'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { formatTime } from '@/lib/format'
import { getJob } from '@/lib/generation/repo'
import { JOB_STATUS_LABELS, type Job } from '@/lib/generation/types'
import { PreviewTrigger } from '@/components/image-preview'
import { MaskedImage } from '@/components/masked-image'
import { CopyButton } from '../../templates/copy-button'
import { DeleteAssetButton, DeleteJobButton, PollWhileRunning, RetryButton } from './job-actions'
import { Uploader } from './uploader'

// 页面上的 Server Action（重试）会触发 API 出图，after() 最多跑满这个时长
export const maxDuration = 300

export default function JobPage(props: PageProps<'/generate/[id]'>) {
  return (
    <div className="max-w-6xl">
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <JobDetail params={props.params} />
      </Suspense>
    </div>
  )
}

const STATUS_STYLES: Record<Job['status'], string> = {
  awaiting_upload: 'bg-amber-100 text-amber-800',
  running: 'bg-blue-100 text-blue-800',
  succeeded: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-700',
}

async function JobDetail({ params }: { params: PageProps<'/generate/[id]'>['params'] }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const job = await getJob(id)
  if (!job) notFound()

  const isManual = job.driver === 'manual'
  const vars = Object.entries(job.variables)

  return (
    <>
      <PollWhileRunning running={job.status === 'running'} />

      <div className="mb-4 flex flex-wrap items-center gap-2 sm:mb-6 sm:gap-3">
        <Link href="/generate/history" className="text-sm text-neutral-500 hover:underline">
          ← 生成记录
        </Link>
        <h1 className="text-xl font-semibold">生成任务</h1>
        <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLES[job.status]}`}>{JOB_STATUS_LABELS[job.status]}</span>
        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
          {job.templateId && (
            <Link href={`/generate?template=${job.templateId}`} className="btn">
              用同一模版再生成
            </Link>
          )}
          <DeleteJobButton jobId={job.id} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
        <div className="flex flex-col gap-4">
          {job.status === 'running' && (
            <div className="card p-8 text-center text-sm text-neutral-500">
              正在调用「{job.connectorName}」生成，通常需要 10–60 秒，页面会自动刷新…
            </div>
          )}

          {job.status === 'failed' && (
            <div className="card flex items-start gap-4 border-red-200 bg-red-50 p-4">
              <p className="flex-1 text-sm break-all text-red-700">生成失败：{job.error}</p>
              <RetryButton jobId={job.id} />
            </div>
          )}

          {isManual && (
            <div className="card p-4">
              <ol className="mb-4 list-decimal pl-5 text-sm leading-relaxed text-neutral-600">
                <li>复制右侧的提示词</li>
                <li>
                  到{' '}
                  {job.connectorWebsite ? (
                    <a href={job.connectorWebsite} target="_blank" rel="noreferrer" className="underline">
                      {job.connectorName}
                    </a>
                  ) : (
                    job.connectorName
                  )}{' '}
                  生成图片并下载
                </li>
                <li>把图片拖到下面，会直接存到 R2</li>
              </ol>
              <Uploader jobId={job.id} />
            </div>
          )}

          {job.assets.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {job.assets.map((a, i) => (
                <figure key={a.id} className="group card relative overflow-hidden">
                  {/* 预签名地址一小时过期，不走 next/image 的优化缓存 */}
                  <PreviewTrigger
                    images={job.assets.map((x) => ({ url: x.url, downloadUrl: x.downloadUrl }))}
                    index={i}
                    className="block w-full cursor-zoom-in"
                  >
                    <MaskedImage src={a.thumbUrl} className="aspect-[3/4] w-full bg-neutral-100" />
                  </PreviewTrigger>
                  <figcaption className="flex items-center justify-between px-2 py-1.5 text-xs text-neutral-500">
                    <span>
                      {a.width && a.height ? `${a.width}×${a.height}` : ''} · {(a.sizeBytes / 1024 / 1024).toFixed(1)}MB
                    </span>
                    <a href={a.downloadUrl} className="hover:underline">下载</a>
                  </figcaption>
                  <div className="absolute top-2 right-2 flex gap-1 md:hidden md:group-hover:flex">
                    <PreviewTrigger
                      images={job.assets.map((x) => ({ url: x.url, downloadUrl: x.downloadUrl }))}
                      index={i}
                      className="rounded bg-white/90 px-2 py-0.5 text-xs hover:bg-white"
                    >
                      原图
                    </PreviewTrigger>
                    <DeleteAssetButton assetId={a.id} />
                  </div>
                </figure>
              ))}
            </div>
          )}
        </div>

        <aside className="card h-fit p-4 text-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-medium">提示词</h2>
            <CopyButton text={job.prompt} label="复制" />
          </div>
          <p className="whitespace-pre-wrap rounded-md bg-neutral-50 p-3 leading-relaxed">{job.prompt}</p>

          <dl className="mt-4 grid grid-cols-[72px_1fr] gap-y-1.5 text-xs">
            <dt className="text-neutral-500">连接器</dt>
            <dd>{job.connectorName}</dd>
            {job.templateId && (
              <>
                <dt className="text-neutral-500">模版</dt>
                <dd>
                  <Link href={`/templates/${job.templateId}`} className="hover:underline">
                    查看模版
                  </Link>{' '}
                  · v{job.templateVersion}
                </dd>
              </>
            )}
            {vars.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="truncate text-neutral-500">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            {job.params.model && (
              <>
                <dt className="text-neutral-500">模型</dt>
                <dd className="font-mono">{job.params.model}</dd>
              </>
            )}
            {job.params.size && (
              <>
                <dt className="text-neutral-500">尺寸</dt>
                <dd>{job.params.size}</dd>
              </>
            )}
            <dt className="text-neutral-500">创建于</dt>
            <dd>{formatTime(job.createdAt)}</dd>
          </dl>
        </aside>
      </div>
    </>
  )
}
