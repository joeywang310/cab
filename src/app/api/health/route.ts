import { isR2Configured } from '@/lib/env'

/**
 * 部署自检：只回答「配了没」「连得上吗」，不返回任何密钥内容。
 * 排查线上白屏、登录失败时先看这里。
 */
export async function GET() {
  const env = {
    supabaseUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    supabaseKey: Boolean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    ownerEmail: Boolean(process.env.OWNER_EMAIL),
    encryptionKey: Boolean(process.env.CONNECTOR_ENCRYPTION_KEY),
    r2: isR2Configured(),
  }

  let db: string
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '' },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    })
    db = res.ok ? 'ok' : `HTTP ${res.status}`
  } catch (e) {
    db = `连不上：${e instanceof Error ? e.message : String(e)}`
  }

  const missingEnv = Object.entries(env).filter(([, v]) => !v).map(([k]) => k)
  return Response.json(
    { ok: missingEnv.length === 0 && db === 'ok', env, db, missingEnv, region: process.env.VERCEL_REGION ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
