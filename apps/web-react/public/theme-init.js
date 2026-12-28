// 首帧主题 + 站名：避免深/浅与默认站名闪烁（head 同步引入，外部文件免 CSP inline hash）。
// 服务端预置 meta 与本地缓存按 savedAt 取新（CDN 旧 HTML 时本地更新）。
// 首帧主题 + 站名：避免深/浅与默认站名闪烁。
// 服务端预置 meta 与本地缓存按 savedAt 取新（CDN 旧 HTML 时本地更新）。
try {
  var t = localStorage.getItem('geeknav-theme') || localStorage.getItem('home-nav-theme') || 'dark'
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  if (dark) document.documentElement.classList.add('dark')
  var injected = null
  var injectedEl = document.querySelector('meta[name="geeknav-site-meta"]')
  if (injectedEl) { try { injected = JSON.parse(injectedEl.content) } catch (e) {} }
  var cached = null
  try { cached = JSON.parse(localStorage.getItem('geeknav-site-meta') || localStorage.getItem('home-nav-site-meta') || 'null') } catch (e) {}
  var preset = null
  if (injected && cached) preset = (injected.savedAt || 0) >= (cached.savedAt || 0) ? injected : cached
  else preset = injected || cached
  var meta = (preset && preset.meta) || {}
  var brand = String(meta.title || '').trim()
  if (brand) {
    var labels = {
      '/login': '登录', '/docker': 'Docker', '/monitor': '监控', '/prompts': '提示词',
      '/skills': 'Skill', '/notes': '知识库', '/todos': '待办', '/admin': '管理员面板',
      '/profile': '个人中心', '/privacy': '隐私政策', '/terms': '用户协议', '/disclaimer': '免责声明'
    }
    var label = labels[location.pathname]
    document.title = label ? label + ' · ' + brand : brand
  }
  document.querySelector('link[rel="icon"]').href =
    meta.faviconUrl || (dark ? '/logo-dark.png?v=geeknav3' : '/logo-light.png?v=geeknav3')
} catch (e) {}
