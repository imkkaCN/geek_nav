import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import '@/lib/focus-return'
import { initI18n } from '@/lib/i18n'
import { registerServiceWorker } from '@/lib/pwa-install'

initI18n()
registerServiceWorker()

// 部署后旧页面点懒加载路由（个人中心等）会拉到已不存在的 chunk：
// 自动整页刷新拿新版（60 秒内只刷一次，防死循环）
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault()
  const KEY = 'geeknav-chunk-reload-at'
  const last = Number(sessionStorage.getItem(KEY) || 0)
  if (Date.now() - last > 60_000) {
    sessionStorage.setItem(KEY, String(Date.now()))
    window.location.reload()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
