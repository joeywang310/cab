// 只允许选择本套图仍在使用的分镜，每个分镜至多一个版本。
export function resolveFinals<T extends { id: string }>(
  jobs: { shot_index: number | null; assets: T[] }[],
  shots: { index: number }[],
  ids: string[],
) {
  const active = new Set(shots.map((s) => s.index))
  const candidates = new Map<string, { index: number; asset: T }>()
  for (const { shot_index: index, assets } of jobs) {
    if (index == null || !active.has(index)) continue
    for (const asset of assets) candidates.set(asset.id, { index, asset })
  }
  const seen = new Set<number>()
  return ids.flatMap((id) => {
    const hit = candidates.get(id)
    if (!hit || seen.has(hit.index)) return []
    seen.add(hit.index)
    return [hit.asset]
  })
}

export function failureAdvice(message: string) {
  if (/额度|余额|insufficient|billing|credit balance/i.test(message)) return '可用额度不足，请检查余额或换模型后重试。'
  if (/审核|拒绝生成|refused|safety|moderation|content.policy/i.test(message))
    return '内容审核未通过，请先修改分镜，再重新生成。'
  if (/429|限流|rate.limit/i.test(message)) return '请求过于频繁，请稍后重试。'
  if (/超时|timeout|HTTP 5\d\d/i.test(message)) return '上游服务超时或暂不可用，请稍后重试或切换模型。'
  return '生成失败，请检查错误详情和出图设置。'
}
