/** 出图被内容审核拒绝后，把分镜改写成更稳妥的说法再试一次。纯函数，不调接口 */

/**
 * 厂商拒图时报错里常见的字眼。各家措辞不一样，宁可多认几个：
 * 认错的代价只是多一次改写重试，漏认的代价是用户自己去改分镜
 */
const MODERATION_PATTERNS = [
  /moderation/i,
  /content[\s_-]*policy/i,
  /content[\s_-]*filter/i,
  /safety/i,
  /\bsafe\b/i,
  /sensitive/i,
  /inappropriate/i,
  /prohibited/i,
  /not\s+allowed/i,
  /violat/i,
  /rejected/i,
  /refus/i,
  /blocked/i,
  /nsfw/i,
  /违规/,
  /违反/,
  /审核/,
  /敏感/,
  /不当/,
  /拒绝/,
  /安全策略/,
  /内容政策/,
]

/** 超时、网关、限流这类错误和内容无关，改写也没用 */
const TRANSIENT_PATTERNS = [/timeout/i, /超时/, /网关/, /HTTP 5\d\d/, /HTTP 429/, /rate.?limit/i, /限流/, /ECONNRESET/i]

export function isModerationError(error: string | null | undefined): boolean {
  if (!error) return false
  if (TRANSIENT_PATTERNS.some((p) => p.test(error))) return false
  return MODERATION_PATTERNS.some((p) => p.test(error))
}

export const REWRITE_SYSTEM = `你是小红书人像摄影的分镜编辑。下面这条分镜交给生图模型时被内容审核拒绝了，请改写成能通过审核的版本。

规则：
- 保留原来的景别、机位、场景互动、道具和表情，让画面意图尽量不变
- 去掉或换掉容易被判定为性暗示的说法：身体部位（胸、腰、臀、腿根等）、暴露、贴身、湿身、透视、躺姿特写、背面裸露、诱惑、性感等
- 姿势太容易被误判时（例如趴、跪、躺在水里、背对镜头露背），换成相近但更日常的姿势，例如侧身站立回眸、坐着抱膝、靠着栏杆
- 20–50 字，逗号分隔的短语，中文
只输出改写后的这条分镜，不要解释，不要引号。`

export function rewriteUserPrompt(theme: string, shot: string, error: string) {
  return [`本组设定：${theme.trim()}`, `被拒的分镜：${shot.trim()}`, `厂商报错：${error.slice(0, 300)}`].join('\n')
}

/** 清理模型返回：去掉引号、前缀、多余的行 */
export function parseRewrite(text: string): string | null {
  const line = text
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*/g, ''))
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  if (!line) return null
  const cleaned = line
    .replace(/^(改写后|分镜|新分镜)[:：]\s*/, '')
    .replace(/^["'“”「」『』]+|["'“”「」『』]+$/g, '')
    .trim()
  if (cleaned.length < 4 || cleaned.length > 500) return null
  return cleaned
}
