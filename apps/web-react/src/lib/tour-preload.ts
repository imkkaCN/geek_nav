/**
 * 引导路由预加载：欢迎卡出现/引导开始时 idle 预取全部步骤页面 chunk，
 * 切步时代码已在内存，无懒加载等待。与 App.tsx 的 lazy() 同一 import
 * specifier，Vite 产出同一 chunk，不重复打包。
 */
let started = false
export function preloadTourRoutes() {
  if (started) return
  started = true
  const run = () => {
    void import('@/pages/DockerPage')
    void import('@/pages/MonitorPage')
    void import('@/pages/ContentPages')
    void import('@/pages/ProfilePage')
  }
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 800 })
  else setTimeout(run, 50)
}
