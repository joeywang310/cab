'use server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import { resolveFinals } from '@/lib/series/finals'
import { requireOwner } from '@/lib/auth'
import { getCharacterRefs, type CharacterRefs } from '@/lib/characters/repo'
import { getDriver } from '@/lib/connectors/drivers'
import { getResolvedConnector, listConnectors } from '@/lib/connectors/repo'
import type { ResolvedConnector } from '@/lib/connectors/types'
import { isR2Configured } from '@/lib/env'
import { runImageJob } from '@/lib/generation/run'
import { IMAGE_SIZES, SERIES_TIMEOUT_MS, type Job } from '@/lib/generation/types'
import {
  MAX_SHOTS,
  MIN_SHOTS,
  THEME_FROM_IMAGE_INSTRUCTION,
  THEME_FROM_IMAGE_SYSTEM,
  composeShotPrompt,
  parsePlanResponse,
  parseThemeResponse,
  planSystemPrompt,
  planUserPrompt,
  type Shot,
  type ThemeFromImage,
} from '@/lib/series/plan'
import { CAPTION_SYSTEM, captionUserPrompt, parseCaptionResponse, type SeriesCaption } from '@/lib/series/caption'
import {
  CHAT_MAX_IMAGE_CHARS,
  CHAT_MAX_IMAGES,
  CHAT_MAX_TEXT,
  CHAT_MAX_TURNS,
  chatSystemPrompt,
} from '@/lib/series/chat'
import { isModerationError, parseRewrite, REWRITE_SYSTEM, rewriteUserPrompt } from '@/lib/series/rewrite'
import { deleteObjects } from '@/lib/storage/r2'

type Supabase = Awaited<ReturnType<typeof requireOwner>>['supabase']

// 思考模型会先花上千 token 思考，额度给足，避免正文被截断
const PLAN_MAX_TOKENS = 6000

const planSchema = z.object({
  connectorId: z.uuid('请选择用来规划分镜的文本连接器'),
  theme: z.string().trim().min(1, '先写本组设定').max(2000),
  characterId: z.uuid().optional(),
  count: z.number().int().min(MIN_SHOTS).max(MAX_SHOTS),
  /** 从参考照拆出来的第 1 张分镜；有的话固定放第一个 */
  firstShot: z.string().trim().max(500).optional(),
  existing: z.array(z.object({ shot: z.string().max(500), locked: z.boolean() })).max(MAX_SHOTS).optional(),
  instruction: z.string().trim().max(500).optional(),
  target: z.number().int().min(1).max(MAX_SHOTS).optional(),
})

/** 用文本模型规划分镜，只返回结果给页面预览，不落库 */
export async function planShots(input: z.input<typeof planSchema>): Promise<{ shots?: Shot[]; error?: string }> {
  await requireOwner()
  const parsed = planSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const v = parsed.data

  if (v.target && (!v.existing?.[v.target - 1] || v.target > v.count || v.existing[v.target - 1].locked)) {
    return { error: '请选择一个未锁定的分镜' }
  }
  if (v.existing?.slice(v.count).some(s => s.locked)) return { error: '不能删去锁定分镜，请先解锁或增加张数' }
  const context = [
    planUserPrompt(v.theme, undefined, v.firstShot),
    v.existing?.length && '原分镜如下。锁定项原样保留，其他动作与锁定项错开。检查场景和道具，按最新设定修正冲突。',
    ...(v.existing ?? []).map((s,i) => `${i+1}. ${s.locked ? '[锁定]' : ''}${s.shot}`),
    v.instruction && `调整要求：${v.instruction}`,
    v.target && `只替换第 ${v.target} 个分镜，设计不同的动作，JSON 的 shots 数组只返回这一个新分镜。`,
  ].filter(Boolean).join('\n')
  const connector = await getResolvedConnector(v.connectorId)
  if (!connector || !connector.enabled || !connector.capabilities.includes('text')) {
    return { error: '连接器不存在、已停用，或没有开启文本能力' }
  }
  const driver = getDriver(connector.driver)
  if (!driver.generateText) return { error: '该连接器不支持文本生成' }

  const character = v.characterId ? await getCharacterRefs(v.characterId) : null

  try {
    const text = await driver.generateText(connector, {
      messages: [
        { role: 'system', content: v.target
          ? '你是摄影分镜师。只生成用户指定的一张，按整组设定给出不同于其他分镜的景别、动作和表情，不写人物长相、服装、身体部位或亲密动作。用 20–50 字中文，只返回 JSON {"shots":["新分镜"]}。'
          : planSystemPrompt(v.count) },
        { role: 'user', content: [character?.name && '人物：' + character.name, context].filter(Boolean).join('\n') },
      ],
      maxTokens: PLAN_MAX_TOKENS,
    })
    const shots = parsePlanResponse(text, v.target ? 1 : v.count)
    if (!shots) return { error: '模型没有按格式返回分镜，再点一次「AI 规划」试试' }
    if (v.target) return { shots: [{ index: v.target, shot: shots[0].shot }] }
    if (shots.length !== v.count) return { error: `只收到 ${shots.length} 个分镜，未替换原内容，请重试` }
    // 模型偶尔会改写第 1 张，这里强制用参考照拆出来的原句
    if (v.firstShot) shots[0] = { index: 1, shot: v.firstShot }
    v.existing?.forEach((s,i) => {
      if (s.locked) shots[i] = { index: i + 1, shot: s.shot }
    })
    return { shots }
  } catch (e) {
    return { error: `规划失败：${e instanceof Error ? e.message : String(e)}` }
  }
}

// data URL 的长度上限：浏览器压到 1280px 的 JPEG 一般 200–400KB，Server Action 请求体上限 1MB
const MAX_IMAGE_DATA_URL = 950_000

const describeSchema = z.object({
  connectorId: z.uuid('请选择识图连接器'),
  image: z
    .string()
    .max(MAX_IMAGE_DATA_URL, '图片太大，请换一张')
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, '图片格式不对'),
})

/** 上传一张参考照，让识图模型拆出本组设定、第 1 张分镜和套图名称 */
export async function describeSeriesImage(
  input: z.input<typeof describeSchema>,
): Promise<{ result?: ThemeFromImage; error?: string }> {
  await requireOwner()
  const parsed = describeSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const v = parsed.data

  const connector = await getResolvedConnector(v.connectorId)
  if (!connector || !connector.enabled || !connector.capabilities.includes('vision')) {
    return { error: '连接器不存在、已停用，或没有开启识图能力' }
  }
  const driver = getDriver(connector.driver)
  if (!driver.describeImage) return { error: '该连接器不支持识图' }

  try {
    const text = await driver.describeImage(connector, {
      image: v.image,
      system: THEME_FROM_IMAGE_SYSTEM,
      instruction: THEME_FROM_IMAGE_INSTRUCTION,
    })
    if (!text.trim()) return { error: '模型没有返回内容，换一个识图模型试试' }
    const result = parseThemeResponse(text)
    if (!result) return { error: '模型没有按格式返回，再试一次' }
    return { result }
  } catch (e) {
    return { error: `识图失败：${e instanceof Error ? e.message : String(e)}` }
  }
}

const chatSchema = z.object({
  connectorId: z.uuid('请选择用来对话的文本连接器'),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(CHAT_MAX_TEXT),
        images: z
          .array(
            z
              .string()
              .max(CHAT_MAX_IMAGE_CHARS, '图片太大，先换一张小一点的')
              .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, '图片格式不对'),
          )
          .max(CHAT_MAX_IMAGES, `一次最多带 ${CHAT_MAX_IMAGES} 张图`)
          .optional(),
      }),
    )
    .min(1, '先说点什么')
    .max(CHAT_MAX_TURNS, '对话太长了，开一组新的吧'),
  /** 让 AI 知道当前填的设定和分镜 */
  theme: z.string().max(2000).optional(),
  shots: z.array(z.string().max(500)).max(MAX_SHOTS).optional(),
  characterId: z.uuid().optional(),
})

export type SeriesChatState = { reply?: string; error?: string }

/** 新建套图页的「和 AI 聊」：多轮对话确定本组设定，可以带图片 */
export async function chatForSeries(input: z.input<typeof chatSchema>): Promise<SeriesChatState> {
  await requireOwner()
  const parsed = chatSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const v = parsed.data

  const connector = await getResolvedConnector(v.connectorId)
  if (!connector || !connector.enabled || !connector.capabilities.includes('text')) {
    return { error: '连接器不存在、已停用，或没有开启文本能力' }
  }
  const driver = getDriver(connector.driver)
  if (!driver.generateText) return { error: '该连接器不支持文本生成' }

  // 只有最后一条用户消息带图：更早的图换成文字占位，请求体不会越聊越大
  const lastImageIndex = v.messages.reduce((last, m, i) => (m.images?.length ? i : last), -1)
  const hasImages = lastImageIndex >= 0
  if (hasImages && !connector.capabilities.includes('vision')) {
    return { error: '这个连接器没有开启识图能力，不能读图。换个开了识图的连接器，或者不带图聊' }
  }
  const messages = v.messages.map((m, i) => {
    const keepImages = i === lastImageIndex ? (m.images ?? []) : []
    const dropped = (m.images?.length ?? 0) > keepImages.length
    const text = `${m.text}${dropped ? '\n（这条消息附带过图片，这里不重复发送）' : ''}`.trim()
    return {
      role: m.role,
      content:
        keepImages.length > 0
          ? [
              { type: 'text' as const, text: text || '看图' },
              ...keepImages.map((url) => ({ type: 'image' as const, dataUrl: url })),
            ]
          : text,
    }
  })

  const character = v.characterId ? await getCharacterRefs(v.characterId) : null

  try {
    const reply = await driver.generateText(connector, {
      messages: [
        {
          role: 'system',
          content: chatSystemPrompt({ characterName: character?.name, theme: v.theme, shots: v.shots }),
        },
        ...messages,
      ],
      maxTokens: 4000,
    })
    const trimmed = reply.trim()
    if (!trimmed) return { error: '模型没有返回内容，再发一次试试' }
    return { reply: trimmed }
  } catch (e) {
    return { error: `对话失败：${e instanceof Error ? e.message : String(e)}` }
  }
}

const shotsSchema = z
  .array(z.object({ index: z.number().int().positive(), shot: z.string().trim().min(1, '分镜不能为空').max(500) }))
  .min(MIN_SHOTS, `至少 ${MIN_SHOTS} 个分镜`)
  .max(MAX_SHOTS, `最多 ${MAX_SHOTS} 个分镜`)

const createSchema = z.object({
  trial: z.boolean(),
  title: z.string().trim().min(1, '请填写套图名称').max(100),
  characterId: z.uuid().optional(),
  connectorId: z.uuid('请选择出图连接器'),
  theme: z.string().trim().min(1, '请填写本组设定').max(2000),
  model: z.string().trim().max(100).optional(),
  size: z.enum(IMAGE_SIZES).optional(),
  shots: shotsSchema,
})

export type CreateSeriesState = { id?: string; error?: string; fieldErrors?: Record<string, string[]> }

/** 校验出图连接器，返回实际使用的参数；不可用时返回错误信息 */
async function resolveImageConnector(
  connectorId: string,
  model: string | undefined,
  character: CharacterRefs | null,
): Promise<{ connector: ResolvedConnector; params: Job['params'] } | { error: string }> {
  const connector = await getResolvedConnector(connectorId)
  if (!connector || !connector.enabled) return { error: '出图连接器不存在或已停用' }
  if (!connector.capabilities.includes('image')) return { error: '这个连接器没有开启图片能力' }
  const driver = getDriver(connector.driver)
  if (!driver.generateImage) return { error: '套图需要能用 API 出图的连接器，手动连接器不支持批量生成' }
  if (character?.images.length && !driver.editImage) {
    return { error: `连接器「${connector.name}」不支持带参考图改图，换一个连接器，或先去掉人物` }
  }
  const usedModel = model ?? connector.models.image
  if (!usedModel) return { error: '请填写图片模型，或在连接器里设置默认图片模型' }
  return { connector, params: { model: usedModel } }
}

/** 给一个分镜建任务，返回任务 id；生成本身由调用方放进 after() */
async function insertShotJob(
  supabase: Supabase,
  seriesId: string,
  connector: ResolvedConnector,
  character: CharacterRefs | null,
  theme: string,
  shot: Shot,
  params: Job['params'],
) {
  const prompt = composeShotPrompt({ appearance: character?.description, theme, shot: shot.shot })
  const { data, error } = await supabase
    .from('generation_jobs')
    .insert({
      type: 'image',
      connector_id: connector.id,
      connector_name: connector.name,
      driver: connector.driver,
      character_id: character?.id ?? null,
      series_id: seriesId,
      shot_index: shot.index,
      prompt,
      variables: {},
      params: { model: params.model, size: params.size, n: 1 },
      status: 'running',
    })
    .select('id')
    .single()
  if (error) throw new Error(`创建第 ${shot.index} 张的任务失败：${error.message}`)
  return { jobId: data.id as string, prompt }
}

/**
 * 被拒后改写分镜用的文本连接器：取第一个开着文本能力、能用 API 调用的。
 * 要在请求里先解析好（after() 里不一定还能读会话），没有就不自动改写
 */
async function findRewriteConnector(): Promise<ResolvedConnector | null> {
  const list = await listConnectors()
  const pick = list.find((c) => c.enabled && c.capabilities.includes('text') && getDriver(c.driver).generateText)
  return pick ? getResolvedConnector(pick.id) : null
}

type ShotRunContext = {
  supabase: Supabase
  seriesId: string
  connector: ResolvedConnector
  character: CharacterRefs | null
  theme: string
  params: Job['params']
  rewriter: ResolvedConnector | null
  /** 多个分镜同时改写时，串行写回 shots，避免互相覆盖 */
  queue: { tail: Promise<unknown> }
}

/** 把改写后的分镜写回套图，原句存在 rewrittenFrom 里给页面展示 */
function saveRewrittenShot(ctx: ShotRunContext, index: number, original: string, rewritten: string) {
  const run = ctx.queue.tail.then(async () => {
    const { data } = await ctx.supabase.from('series_shoots').select('shots').eq('id', ctx.seriesId).single()
    const shots = (data?.shots ?? []) as Shot[]
    // 用户这期间改过这个分镜就不动它
    if (!shots.some((s) => s.index === index && s.shot === original)) return
    const next = shots.map((s) => (s.index === index ? { index, shot: rewritten, rewrittenFrom: s.rewrittenFrom ?? original } : s))
    await ctx.supabase.from('series_shoots').update({ shots: next }).eq('id', ctx.seriesId)
  })
  ctx.queue.tail = run.catch(() => {})
  return run
}

/**
 * 跑一个分镜。被内容审核拒绝时，用文本模型把分镜改写成更稳妥的说法，自动再试一次。
 * 只重试一次：改写后还被拒，就留给用户自己改
 */
async function runShot(ctx: ShotRunContext, job: { jobId: string; prompt: string }, shot: Shot) {
  const references = ctx.character?.images ?? []
  const params = { model: ctx.params.model, size: ctx.params.size, n: 1 }
  const first = await runImageJob(ctx.supabase, job.jobId, ctx.connector, job.prompt, params, references, {
    timeoutMs: SERIES_TIMEOUT_MS,
  })
  if (first.ok || !ctx.rewriter || !isModerationError(first.error)) return

  const driver = getDriver(ctx.rewriter.driver)
  if (!driver.generateText) return

  // 先把重试任务建出来（生成中），看板会继续轮询，不会停在「失败」上
  let retry: { jobId: string; prompt: string }
  try {
    retry = await insertShotJob(ctx.supabase, ctx.seriesId, ctx.connector, ctx.character, ctx.theme, shot, ctx.params)
  } catch {
    return
  }

  let rewritten: string | null = null
  try {
    const text = await driver.generateText(ctx.rewriter, {
      messages: [
        { role: 'system', content: REWRITE_SYSTEM },
        { role: 'user', content: rewriteUserPrompt(ctx.theme, shot.shot, first.error) },
      ],
      maxTokens: PLAN_MAX_TOKENS,
    })
    rewritten = parseRewrite(text)
  } catch {
    rewritten = null
  }

  if (!rewritten || rewritten === shot.shot) {
    await ctx.supabase
      .from('generation_jobs')
      .update({ status: 'failed', error: `被内容审核拒绝，自动改写分镜失败，请手动改分镜后重新生成。原始报错：${first.error}`.slice(0, 1000) })
      .eq('id', retry.jobId)
    return
  }

  const prompt = composeShotPrompt({ appearance: ctx.character?.description, theme: ctx.theme, shot: rewritten })
  await ctx.supabase.from('generation_jobs').update({ prompt }).eq('id', retry.jobId)
  await saveRewrittenShot(ctx, shot.index, shot.shot, rewritten).catch(() => {})

  const second = await runImageJob(ctx.supabase, retry.jobId, ctx.connector, prompt, params, references, {
    timeoutMs: SERIES_TIMEOUT_MS,
  })
  if (!second.ok) {
    await ctx.supabase
      .from('generation_jobs')
      .update({ error: `已自动改写分镜重试一次，仍然失败：${second.error}`.slice(0, 1000) })
      .eq('id', retry.jobId)
  }
}

/** 一次发太多请求容易被平台限流，分批跑 */
async function runLimited<T>(tasks: (() => Promise<T>)[], limit = 5): Promise<void> {
  for (let i = 0; i < tasks.length; i += limit) {
    await Promise.all(tasks.slice(i, i + limit).map((t) => t()))
  }
}

function parseJson(value: FormDataEntryValue | null) {
  try {
    return JSON.parse(String(value ?? '[]'))
  } catch {
    return null
  }
}

/** 保留整套分镜，试拍只创建首张任务 */
export async function createSeries(_prev: CreateSeriesState, formData: FormData): Promise<CreateSeriesState> {
  const { supabase } = await requireOwner()
  if (!isR2Configured()) return { error: 'R2 还没配置，图片无处保存' }

  const parsed = createSchema.safeParse({
    trial: formData.get('mode') === 'trial',
    title: formData.get('title'),
    characterId: formData.get('characterId') || undefined,
    connectorId: formData.get('connectorId'),
    theme: formData.get('theme'),
    model: formData.get('model') || undefined,
    size: formData.get('size') || undefined,
    shots: parseJson(formData.get('shots')),
  })
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors }
  const v = parsed.data
  // 序号以页面顺序为准，重新编号，避免增删后出现空洞
  const shots = v.shots.map((s, i) => ({ index: i + 1, shot: s.shot }))

  const character = v.characterId ? await getCharacterRefs(v.characterId) : null
  if (v.characterId && !character) return { fieldErrors: { characterId: ['人物不存在'] } }

  const resolved = await resolveImageConnector(v.connectorId, v.model, character)
  if ('error' in resolved) return { fieldErrors: { connectorId: [resolved.error] } }
  const params = { ...resolved.params, ...(v.size && { size: v.size }) }

  const { data: series, error } = await supabase
    .from('series_shoots')
    .insert({
      title: v.title,
      character_id: character?.id ?? null,
      connector_id: resolved.connector.id,
      theme: v.theme,
      shots,
      params,
    })
    .select('id')
    .single()
  if (error) return { error: `创建套图失败：${error.message}` }

  const targets = v.trial ? shots.slice(0, 1) : shots
  let jobs
  try {
    jobs = await Promise.all(
      targets.map((s) => insertShotJob(supabase, series.id, resolved.connector, character, v.theme, s, params)),
    )
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }

  // 试拍严格限定一次出图调用，不触发自动改写重试。
  const ctx: ShotRunContext = {
    supabase,
    seriesId: series.id,
    connector: resolved.connector,
    character,
    theme: v.theme,
    params,
    rewriter: v.trial ? null : await findRewriteConnector().catch(() => null),
    queue: { tail: Promise.resolve() },
  }
  after(() => Promise.all(jobs.map((j, i) => runShot(ctx, j, targets[i]))))

  return { id: series.id }
}

const regenerateSchema = z.object({
  seriesId: z.uuid(),
  index: z.number().int().positive(),
  /** 改过分镜文字时传新的，不传就用原来的 */
  shot: z.string().trim().min(1).max(500).optional(),
})

/** 重新生成一个分镜。旧的结果保留，看板上可以切换回去 */
export async function regenerateShot(input: z.input<typeof regenerateSchema>) {
  const { supabase } = await requireOwner()
  const v = regenerateSchema.parse(input)

  const { data, error } = await supabase
    .from('series_shoots')
    .select('id, character_id, connector_id, theme, shots, params, updated_at')
    .eq('id', v.seriesId)
    .single()
  if (error) throw new Error(`读取套图失败：${error.message}`)

  const shots = (data.shots ?? []) as Shot[]
  const current = shots.find((s) => s.index === v.index)
  if (!current) throw new Error('分镜不存在')

  const shot: Shot = v.shot && v.shot !== current.shot ? { index: v.index, shot: v.shot } : current
  if (v.shot && v.shot !== current.shot) {
    const next = shots.map((s) => (s.index === v.index ? shot : s))
    const { error: updateError } = await supabase.from('series_shoots').update({ shots: next }).eq('id', v.seriesId)
    if (updateError) throw new Error(`保存分镜失败：${updateError.message}`)
  }

  if (!data.connector_id) throw new Error('原出图连接器已被删除，新建一组套图吧')
  // 按人物当前的参考照生成：中途收进参考照的定妆照也会用上
  const character = data.character_id ? await getCharacterRefs(data.character_id) : null
  const params = (data.params ?? {}) as Job['params']
  const resolved = await resolveImageConnector(data.connector_id, params.model, character)
  if ('error' in resolved) throw new Error(resolved.error)

  const job = await insertShotJob(supabase, v.seriesId, resolved.connector, character, data.theme, shot, params)
  const ctx: ShotRunContext = {
    supabase,
    seriesId: v.seriesId,
    connector: resolved.connector,
    character,
    theme: data.theme,
    params,
    rewriter: await findRewriteConnector().catch(() => null),
    queue: { tail: Promise.resolve() },
  }
  after(() => runShot(ctx, job, shot))
  refresh()
}

/** 删除套图和它生成的所有图片 */
export async function deleteSeries(seriesId: string) {
  const { supabase } = await requireOwner()
  const id = z.uuid().parse(seriesId)
  const { data: assets } = await supabase
    .from('assets')
    .select('r2_key, thumb_key, job:generation_jobs!inner(series_id)')
    .eq('job.series_id', id)
  // 视频任务的结果文件也一起清
  const { data: videos } = await supabase
    .from('video_jobs')
    .select('result_video_key, result_cover_key')
    .eq('series_id', id)
  const { error } = await supabase.from('series_shoots').delete().eq('id', id)
  if (error) throw new Error(`删除失败：${error.message}`)
  // 任务和素材记录随套图级联删除，R2 文件在这里清理
  await deleteObjects(
    [
      ...(assets ?? []).flatMap((a) => [a.r2_key, a.thumb_key]),
      ...(videos ?? []).flatMap((v) => [v.result_video_key, v.result_cover_key]),
    ].filter(Boolean) as string[],
  ).catch(() => {})
  redirect('/series')
}

const updateShotsSchema = z.object({
  seriesId: z.uuid(),
  shots: z
    .array(
      z.object({
        shot: z.string().trim().min(1, '分镜不能为空').max(500),
        /** 这一条来自原来的第几个分镜；新加的分镜不传 */
        fromIndex: z.number().int().positive().nullable().optional(),
      }),
    )
    .min(MIN_SHOTS, `至少 ${MIN_SHOTS} 个分镜`)
    .max(MAX_SHOTS, `最多 ${MAX_SHOTS} 个分镜`),
})

/**
 * 改已生成套图的分镜列表：加张数、减张数、改文字都走这里。
 * 序号按列表顺序重新编号；带 fromIndex 的分镜把原来的图带过来，
 * 被删掉的分镜，它的任务和 R2 文件一起清掉。
 */
export async function updateSeriesShots(input: z.input<typeof updateShotsSchema>) {
  const { supabase } = await requireOwner()
  const parsed = updateShotsSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0].message)
  const v = parsed.data
  const shots: Shot[] = v.shots.map((s, i) => ({ index: i + 1, shot: s.shot }))

  const { error } = await supabase.from('series_shoots').update({ shots }).eq('id', v.seriesId)
  if (error) throw new Error(`保存分镜失败：${error.message}`)

  const { data: jobs } = await supabase
    .from('generation_jobs')
    .select('id, shot_index')
    .eq('series_id', v.seriesId)

  const keptFrom = new Set(v.shots.map((s) => s.fromIndex).filter((x): x is number => typeof x === 'number'))
  const removed = (jobs ?? []).filter((j) => j.shot_index != null && !keptFrom.has(j.shot_index))

  // 先删掉不再需要的分镜，避免后面改序号时撞车
  if (removed.length) {
    const ids = removed.map((j) => j.id)
    const { data: assets } = await supabase.from('assets').select('r2_key, thumb_key').in('job_id', ids)
    const { error: deleteError } = await supabase.from('generation_jobs').delete().in('id', ids)
    if (!deleteError) {
      await deleteObjects((assets ?? []).flatMap((a) => [a.r2_key, a.thumb_key].filter(Boolean) as string[])).catch(
        () => {},
      )
    }
  }

  // 保留下来的分镜，把原来的任务挪到新序号上
  for (const [i, item] of v.shots.entries()) {
    if (item.fromIndex == null || item.fromIndex === i + 1) continue
    const { error: moveError } = await supabase
      .from('generation_jobs')
      .update({ shot_index: i + 1 })
      .eq('series_id', v.seriesId)
      .eq('shot_index', item.fromIndex)
    if (moveError) throw new Error(`调整分镜序号失败：${moveError.message}`)
  }

  refresh()
}

const regenerateSeriesSchema = z.object({
  seriesId: z.uuid(),
  /** missing 只补还没有图的分镜，all 全部重来 */
  mode: z.enum(['missing', 'all']),
  /** 换模型 / 换连接器重新生成；不传就用套图里存的设置 */
  connectorId: z.uuid().optional(),
  model: z.string().trim().max(100).optional(),
  size: z.enum(IMAGE_SIZES).optional(),
})

/** 把出图设置写回套图，之后的单张重新生成也按这个来 */
async function applySeriesSettings(
  supabase: Supabase,
  seriesId: string,
  patch: { connectorId?: string; model?: string; size?: string | undefined },
  fallback: { connectorId: string | null; params: Job['params']; updatedAt: string },
) {
  const connectorId = patch.connectorId ?? fallback.connectorId
  if (!connectorId) throw new Error('原出图连接器已被删除，换一个连接器再生成')
  const model = patch.model ?? fallback.params.model
  const size = 'size' in patch ? patch.size : fallback.params.size

  const row: Record<string, unknown> = {
    connector_id: connectorId,
    params: { ...fallback.params, model, ...(size ? { size } : { size: null }) },
  }
  const { error } = await supabase.from('series_shoots').update(row).eq('id', seriesId)
    .eq('updated_at', fallback.updatedAt).select('id').single()
  if (error) throw new Error(`保存出图设置失败：${error.message}`)
  return { connectorId, params: row.params as Job['params'] }
}

const settingsSchema = z.object({
  seriesId: z.uuid(),
  connectorId: z.uuid().optional(),
  model: z.string().trim().max(100).optional(),
  size: z.enum(IMAGE_SIZES).optional(),
})

/** 只保存出图设置（换模型 / 换连接器），不生成 */
export async function updateSeriesSettings(input: z.input<typeof settingsSchema>) {
  const { supabase } = await requireOwner()
  const v = settingsSchema.parse(input)

  const { data, error } = await supabase
    .from('series_shoots')
    .select('id, connector_id, params, updated_at')
    .eq('id', v.seriesId)
    .single()
  if (error) throw new Error(`读取套图失败：${error.message}`)

  const params = (data.params ?? {}) as Job['params']
  const connectorId = v.connectorId ?? data.connector_id
  if (!connectorId) throw new Error('还没选出图连接器')

  // 先确认这个组合能用，别存进去之后才报错
  const resolved = await resolveImageConnector(connectorId, v.model ?? params.model, null)
  if ('error' in resolved) throw new Error(resolved.error)

  await applySeriesSettings(
    supabase,
    v.seriesId,
    { connectorId, model: v.model ?? params.model, size: v.size },
    { connectorId, params, updatedAt: data.updated_at },
  )
  refresh()
}

/** 按当前分镜列表重新生成：补齐缺图的，或者整组重来 */
export async function regenerateSeriesShots(input: z.input<typeof regenerateSeriesSchema>) {
  const { supabase } = await requireOwner()
  const v = regenerateSeriesSchema.parse(input)

  const { data, error } = await supabase
    .from('series_shoots')
    .select('id, character_id, connector_id, theme, shots, params, updated_at')
    .eq('id', v.seriesId)
    .single()
  if (error) throw new Error(`读取套图失败：${error.message}`)

  const shots = (data.shots ?? []) as Shot[]
  if (!shots.length) throw new Error('这组套图还没有分镜')

  const { data: jobs, error: jobsError } = await supabase
    .from('generation_jobs')
    .select('shot_index, status, assets(id)')
    .eq('series_id', v.seriesId)

  if (jobsError || !jobs) throw new Error('无法确认已有图片，未提交生成，请稍后重试')
  const running = new Set(
    (jobs ?? []).filter((j) => j.status === 'running' && j.shot_index != null).map((j) => j.shot_index),
  )
  const withImage = new Set(
    (jobs ?? [])
      .filter((j) => j.shot_index != null && (j.assets as { id: string }[]).length > 0)
      .map((j) => j.shot_index),
  )

  const targets = shots.filter((s) => {
    if (running.has(s.index)) return false
    return v.mode === 'all' || !withImage.has(s.index)
  })
  if (!targets.length) {
    throw new Error(v.mode === 'all' ? '所有分镜都在生成中，等一会儿' : '每个分镜都已经有图了，想重来用「全部重新生成」')
  }

  const character = data.character_id ? await getCharacterRefs(data.character_id) : null
  const stored = (data.params ?? {}) as Job['params']
  // 页面换了模型时，先把新设置写回套图，单张重新生成也跟着变
  const applied = await applySeriesSettings(
    supabase,
    v.seriesId,
    { connectorId: v.connectorId, model: v.model, ...(v.size !== undefined && { size: v.size }) },
    { connectorId: data.connector_id, params: stored, updatedAt: data.updated_at },
  )
  const params = applied.params
  const resolved = await resolveImageConnector(applied.connectorId, params.model, character)
  if ('error' in resolved) throw new Error(resolved.error)

  const created = await Promise.all(
    targets.map((s) => insertShotJob(supabase, v.seriesId, resolved.connector, character, data.theme, s, params)),
  )

  const ctx: ShotRunContext = {
    supabase,
    seriesId: v.seriesId,
    connector: resolved.connector,
    character,
    theme: data.theme,
    params,
    rewriter: await findRewriteConnector().catch(() => null),
    queue: { tail: Promise.resolve() },
  }
  after(() => runLimited(created.map((j, i) => () => runShot(ctx, j, targets[i]))))
  refresh()
}

const captionSchema = z.object({
  seriesId: z.uuid(),
  connectorId: z.uuid('请选择写文案的文本连接器'),
})

/** 用文本模型写小红书文案（两个标题、正文、话题），存到套图上 */
export async function generateSeriesCaption(
  input: z.input<typeof captionSchema>,
): Promise<{ caption?: SeriesCaption; error?: string }> {
  const { supabase } = await requireOwner()
  const parsed = captionSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const v = parsed.data

  const connector = await getResolvedConnector(v.connectorId)
  if (!connector || !connector.enabled || !connector.capabilities.includes('text')) {
    return { error: '连接器不存在、已停用，或没有开启文本能力' }
  }
  const driver = getDriver(connector.driver)
  if (!driver.generateText) return { error: '该连接器不支持文本生成' }

  const { data, error } = await supabase
    .from('series_shoots')
    .select('title, theme, shots, character:characters(name)')
    .eq('id', v.seriesId)
    .single()
  if (error) return { error: `读取套图失败：${error.message}` }
  const character = data.character as unknown as { name: string } | null

  try {
    const text = await driver.generateText(connector, {
      messages: [
        { role: 'system', content: CAPTION_SYSTEM },
        {
          role: 'user',
          content: captionUserPrompt({
            title: data.title as string,
            theme: data.theme as string,
            characterName: character?.name,
            shots: ((data.shots ?? []) as Shot[]).map((s) => s.shot),
          }),
        },
      ],
      maxTokens: PLAN_MAX_TOKENS,
    })
    const result = parseCaptionResponse(text)
    if (!result) return { error: '模型没有按格式返回文案，再点一次试试' }
    const caption: SeriesCaption = { ...result, generatedAt: new Date().toISOString() }
    const { error: saveError } = await supabase.from('series_shoots').update({ caption }).eq('id', v.seriesId)
    if (saveError) return { error: `保存文案失败：${saveError.message}` }
    refresh()
    return { caption }
  } catch (e) {
    return { error: `生成文案失败：${e instanceof Error ? e.message : String(e)}` }
  }
}

const count = z.number().int().min(0).max(100_000_000).nullable()
const publishSchema = z.object({
  seriesId: z.uuid(),
  /** null 表示取消发布标记 */
  publishedOn: z.iso.date('日期格式不对').nullable(),
  platform: z.string().trim().max(20).optional(),
  url: z.union([z.url('链接格式不对').max(500), z.literal('')]).optional(),
  likes: count.optional(),
  collects: count.optional(),
  comments: count.optional(),
})

/** 记录发布日期和手动填的互动数据；publishedOn 传 null 就清掉整条记录 */
export async function saveSeriesPublish(input: z.input<typeof publishSchema>): Promise<{ error?: string }> {
  const { supabase } = await requireOwner()
  const parsed = publishSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const v = parsed.data

  const row = v.publishedOn
    ? {
        published_on: v.publishedOn,
        publish_platform: v.platform || '小红书',
        publish_url: v.url || null,
        likes: v.likes ?? null,
        collects: v.collects ?? null,
        comments: v.comments ?? null,
        stats_updated_at: new Date().toISOString(),
      }
    : { published_on: null, publish_url: null, likes: null, collects: null, comments: null, stats_updated_at: null }

  const { error } = await supabase.from('series_shoots').update(row).eq('id', v.seriesId)
  if (error) return { error: `保存失败：${error.message}` }
  refresh()
  return {}
}


// 成片顺序存在套图自己的 JSON 配置中，不随出图请求传给模型。
export async function saveFinals(seriesId: string, ids: string[]) {
  const { supabase, userId } = await requireOwner()
  z.uuid().parse(seriesId)
  z.array(z.uuid()).max(MAX_SHOTS).parse(ids)
  const { data, error } = await supabase.from('series_shoots')
    .select('shots, params, updated_at, jobs:generation_jobs(shot_index, assets(id))')
    .eq('id', seriesId).eq('user_id', userId).single()
  if (error || !data) return '无法读取套图，请刷新后重试'
  if (resolveFinals(data.jobs, data.shots, ids).length !== ids.length) return '分镜已变化，请刷新后重新选择'
  const result = await supabase.from('series_shoots')
    .update({ params: { ...data.params, finalIds: ids } })
    .eq('id', seriesId).eq('user_id', userId).eq('updated_at', data.updated_at).select('id').single()
  if (result.error) return '保存失败，请刷新后重试'
  refresh()
  return null
}
