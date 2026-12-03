import Link from 'next/link'
import { Suspense } from 'react'
import { formatTime } from '@/lib/format'
import { listAllTags, listTemplates } from '@/lib/prompts/repo'
import { CopyButton } from './copy-button'
import { renderTemplate } from '@/lib/prompts/template'

export default function TemplatesPage(props: PageProps<'/templates'>) {
  return (
    <div className="max-w-5xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6">
        <div>
          <h1 className="text-xl font-semibold">模版提示词</h1>
          <p className="mt-1 text-sm text-neutral-500">可复用的单条提示词，用 {'{{变量}}'} 标记可替换的部分</p>
        </div>
        <Link href="/templates/new" className="btn-primary">
          新建模版
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-neutral-500">加载中…</p>}>
        <TemplateList searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

async function TemplateList({ searchParams }: { searchParams: PageProps<'/templates'>['searchParams'] }) {
  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q : ''
  const tag = typeof params.tag === 'string' ? params.tag : ''
  const [templates, tags] = await Promise.all([listTemplates({ q, tag }), listAllTags()])

  return (
    <>
      <form className="mb-4 flex items-center gap-2">
        <input name="q" defaultValue={q} placeholder="搜索名称、内容" className="input max-w-xs" />
        {tag && <input type="hidden" name="tag" value={tag} />}
        <button className="btn">搜索</button>
        <div className="ml-2 flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <Link
              key={t}
              href={{ pathname: '/templates', query: { ...(q && { q }), ...(t !== tag && { tag: t }) } }}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${
                t === tag ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 text-neutral-600 hover:bg-neutral-100'
              }`}
            >
              {t}
            </Link>
          ))}
        </div>
      </form>

      {templates.length === 0 ? (
        <div className="card p-10 text-center text-sm text-neutral-500">
          {q || tag ? '没有匹配的模版' : '还没有模版。先写一条常用的提示词，把会变的部分换成 {{变量}}。'}
        </div>
      ) : (
        <div className="card divide-y divide-neutral-200">
          {templates.map((t) => (
            <div key={t.id} className="flex items-start gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Link href={`/templates/${t.id}`} className="font-medium hover:underline">
                    {t.name}
                  </Link>
                  <span className="font-mono text-xs text-neutral-400">v{t.currentVersion}</span>
                  {t.tags.map((tg) => (
                    <span key={tg} className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">
                      {tg}
                    </span>
                  ))}
                </div>
                {t.description && <p className="mt-0.5 text-xs text-neutral-500">{t.description}</p>}
                <p className="mt-1 line-clamp-2 font-mono text-xs text-neutral-600">{t.content}</p>
                <p className="mt-1 text-xs text-neutral-400">
                  {t.variables.length > 0 && <>变量：{t.variables.map((v) => v.name).join('、')} · </>}
                  更新于 {formatTime(t.updatedAt)}
                </p>
              </div>
              <CopyButton text={renderTemplate(t.content, t.variables)} label="复制" />
              <Link href={`/templates/${t.id}`} className="btn">
                编辑
              </Link>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
