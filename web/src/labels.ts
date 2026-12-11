// 每門課一張書標：平塗色＋一個字的索書號。色都壓到能放白字（對比 ≥ 4.5）
const PALETTE = ['#B23A2A', '#2B579A', '#A85A14', '#17766E', '#A23668', '#6E5129', '#5C6E22', '#44526E']

type Label = { color: string; mark: string }

// 後台設定檔指定的書標，跟著課程清單送來；沒指定的課照課程代號自動配色
const configured: Record<string, Label> = {}

export function rememberLabels(courses: { id: string; label?: Label | null }[]) {
  for (const c of courses) if (c.label) configured[c.id] = c.label
}

export function labelFor(courseId: string, title?: string): Label {
  const known = configured[courseId]
  if (known) return known
  let h = 0
  for (const ch of courseId) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  const name = (title ?? courseId).replace(/^[a-z]+-/, '').replace(/^[\d\s同學]+/, '')
  return { color: PALETTE[h % PALETTE.length], mark: [...name][0] ?? '課' }
}
