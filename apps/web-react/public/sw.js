// GeekNav Service Worker：只缓存静态壳，绝不缓存 API / 登录数据 / 上传文件。
// 更新策略防卡旧版：导航 network-first（在线永远拿最新 HTML，离线才回退壳），
// 带 hash 的 /assets/ cache-first（文件名变即新版），其余静态 stale-while-revalidate。
// 新 SW 立即 skipWaiting + claim，不等旧页面全关；改缓存策略时升 CACHE 版本清旧桶。
const CACHE = 'geeknav-shell-v2'
// 子路径部署（fnOS 网关 /app/geeknav/）下所有路径以 SW 自身位置为基准，
// 不能写死根路径：否则预缓存到宿主桌面、API 判断失效会把接口响应进缓存。
const BASE = self.location.pathname.replace(/sw\.js$/, '')
const SHELL = [
  BASE,
  BASE + 'manifest.webmanifest',
  BASE + 'theme-init.js',
  BASE + 'favicon-dark.svg',
  BASE + 'favicon-light.svg',
  BASE + 'icon-192.png',
  BASE + 'icon-512.png',
  BASE + 'icon-maskable-512.png',
  BASE + 'apple-touch-icon.png',
]

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL))
      .catch(() => undefined) // 预缓存失败不阻塞安装，在线照常
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // API 与上传：纯网络，永不进缓存（登录态数据、访客/登录差异都不能串）
  if (url.pathname.startsWith(BASE + 'api/') || url.pathname.startsWith(BASE + 'uploads/')) return

  // 页面导航：network-first，离线回退缓存壳（SPA 路由靠前端接管）
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(BASE, copy)).catch(() => undefined)
          }
          return res
        })
        .catch(() => caches.match(BASE).then((r) => r || Response.error())),
    )
    return
  }

  // 带 hash 的构建产物：immutable，cache-first
  if (url.pathname.startsWith(BASE + 'assets/')) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined)
        }
        return res
      })),
    )
    return
  }

  // 其余同源静态（图标/旗帜/导航图标等）：先给缓存，后台更新
  e.respondWith(
    caches.match(req).then((hit) => {
      const refresh = fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined)
        }
        return res
      }).catch(() => hit || Response.error())
      return hit || refresh
    }),
  )
})
