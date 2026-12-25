/**
 * 时间显示统一入口：API 返回真实时刻 ISO（带 Z），前端按浏览器本地时区
 * 格式化（国内即北京时间）。禁止各页面手写 toLocaleString 造成口径不一。
 * 后端 DATETIME 墙钟为 Asia/Shanghai、驱动 timezone=+08:00，见 api timezone.ts。
 */
export function fmtDateTime(iso?: string | null, fallback = ''): string {
  if (!iso) return fallback
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fallback
  return d.toLocaleString('zh-CN', { hour12: false })
}
export function fmtDateTimeShort(iso?: string | null, fallback = ''): string {
  if (!iso) return fallback
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fallback
  return d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}
