/**
 * 双入口基路径：根部署（直连 2027 / 域名）为 ''；
 * fnOS 统一网关桌面入口为 /app/<appname>（运行时按路径识别，
 * 同一份构建两种入口都能开，不再写死构建期 base）。
 */
export function appBase(): string {
  const built = import.meta.env.BASE_URL.replace(/\/$/, '')
  if (built) return built
  const m = window.location.pathname.match(/^\/app\/[^/]+(?=\/|$)/)
  return m ? m[0] : ''
}
