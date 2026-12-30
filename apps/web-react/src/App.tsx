'use client'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import AppHeader from '@/components/layout/AppHeader'
import AppFooter from '@/components/layout/AppFooter'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAuthStore } from '@/stores/auth'
import AuthTransition from '@/components/auth/AuthTransition'
import * as authApi from '@/api/auth'
import { useSettingsStore } from '@/stores/settings'
import HomePage from '@/pages/HomePage'
import TourOverlay from '@/components/tour/TourOverlay'
import GlassLibAuto from '@/components/feature/GlassLibAuto'
import LoginPage from '@/pages/LoginPage'
import LoginModal from '@/components/auth/LoginModal'
import { useLoginStore } from '@/stores/login'
import { useNavigate } from 'react-router'
import { appBase } from '@/lib/base-path'

// 阶段 2：Docker/监控页懒加载（xterm 等重依赖不进首屏）
const DockerPage = lazy(() => import('@/pages/DockerPage'))
const MonitorPage = lazy(() => import('@/pages/MonitorPage'))
// 阶段 3：内容四件套/个人中心/管理员懒加载（全部路由已迁移，无占位页）
const PromptsPage = lazy(() =>
  import('@/pages/ContentPages').then((m) => ({ default: m.PromptsPage })))
const SkillsPage = lazy(() =>
  import('@/pages/ContentPages').then((m) => ({ default: m.SkillsPage })))
const NotesPage = lazy(() =>
  import('@/pages/ContentPages').then((m) => ({ default: m.NotesPage })))
const TodosPage = lazy(() =>
  import('@/pages/ContentPages').then((m) => ({ default: m.TodosPage })))
const SkillDetailPage = lazy(() =>
  import('@/pages/ContentPages').then((m) => ({ default: m.SkillDetailPage })))
const PromptDetailPage = lazy(() =>
  import('@/pages/ContentPages').then((m) => ({ default: m.PromptDetailPage })))
const ProfilePage = lazy(() => import('@/pages/ProfilePage'))
const AdminPage = lazy(() => import('@/pages/AdminPage'))
const LegalPage = lazy(() => import('@/pages/LegalPage'))
const StatusPage = lazy(() => import('@/pages/StatusPage'))

const pageLabels: Record<string, string> = {
  '/login': '登录', '/docker': 'Docker', '/monitor': '监控', '/prompts': '提示词',
  '/skills': 'Skill', '/notes': '知识库', '/todos': '待办', '/admin': '管理员面板',
  '/profile': '个人中心', '/status': '服务状态', '/privacy': '隐私政策', '/terms': '用户协议', '/disclaimer': '免责声明',
}

function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const loginOpen = useLoginStore((s) => s.open)
  const loginRedirect = useLoginStore((s) => s.redirect)
  const closeLogin = useLoginStore((s) => s.closeLogin)
  const userId = useAuthStore((s) => s.user?.id)
  const theme = useSettingsStore((s) => s.theme)
  const siteTitle = useSettingsStore((s) => s.siteTitle)
  const resolvedTheme = theme === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme

  // 壁纸动画降耗：滚动中/页面不可见时暂停（index.css body.wallpaper-paused）
  useEffect(() => {
    let timer: number | undefined
    const pause = () => document.body.classList.add('wallpaper-paused')
    const resume = () => { if (!document.hidden) document.body.classList.remove('wallpaper-paused') }
    const onScroll = () => {
      pause()
      window.clearTimeout(timer)
      timer = window.setTimeout(resume, 180)
    }
    const onVisibility = () => { if (document.hidden) pause(); else resume() }
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearTimeout(timer)
      document.body.classList.remove('wallpaper-paused')
    }
  }, [])
  useEffect(() => {
    void useAuthStore.getState().refresh() // 首帧用缓存渲染，后台校准登录态
    void authApi.fetchProviders() // 预热登录方式缓存，点登录不闪中间态
    void useSettingsStore.getState().loadSiteMeta()
  }, [])
  // 登录态变化后同步功能开关/prefs，以服务端为准
  useEffect(() => {
    void useSettingsStore.getState().syncFeatures(!!userId)
    void useSettingsStore.getState().syncPrefs(!!userId)
  }, [userId])
  useEffect(() => {
    const brand = siteTitle.trim()
    const label = pageLabels[location.pathname]
      ?? (location.pathname.startsWith('/notes/') ? '知识库'
        : location.pathname.startsWith('/skills/') ? 'Skill'
        : location.pathname.startsWith('/prompts/') ? '提示词' : undefined)
    document.title = label ? `${label} · ${brand || 'GeekNav'}`
      : brand || 'GeekNav'
  }, [location.pathname, siteTitle])
  useEffect(() => {
    if (!location.hash) {
      window.scrollTo({ top: 0 })
      return
    }
    // hash 锚点（如 /profile#servers、#alert-channels）：等懒加载页渲染后滚动，
    // 顶栏偏移由目标元素 scroll-mt 处理（对齐 Vue router scrollBehavior top:110）
    let tries = 0
    const timer = setInterval(() => {
      const el = document.getElementById(location.hash.slice(1))
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        clearInterval(timer)
      } else if (++tries > 20) clearInterval(timer)
    }, 100)
    return () => clearInterval(timer)
  }, [location.pathname, location.hash])

  // 状态页只显示状态本身（博客外链进入），不带站内顶栏/页脚，底部署名在 StatusPage 内
  const bare = location.pathname === '/status' || location.pathname.startsWith('/status/')
  return (
    <TooltipProvider>
      {!bare && <AppHeader />}
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/docker" element={<Suspense fallback={null}><DockerPage /></Suspense>} />
        <Route path="/monitor" element={<Suspense fallback={null}><MonitorPage /></Suspense>} />
        <Route path="/prompts" element={<Suspense fallback={null}><PromptsPage /></Suspense>} />
        <Route path="/prompts/:id" element={<Suspense fallback={null}><PromptDetailPage /></Suspense>} />
        <Route path="/skills" element={<Suspense fallback={null}><SkillsPage /></Suspense>} />
        <Route path="/skills/:id" element={<Suspense fallback={null}><SkillDetailPage /></Suspense>} />
        <Route path="/notes" element={<Suspense fallback={null}><NotesPage /></Suspense>} />
        <Route path="/notes/:id" element={<Suspense fallback={null}><NotesPage /></Suspense>} />
        <Route path="/todos" element={<Suspense fallback={null}><TodosPage /></Suspense>} />
        <Route path="/terminal" element={<Navigate to="/docker" replace />} />
        <Route path="/admin" element={<Suspense fallback={null}><AdminPage /></Suspense>} />
        <Route path="/profile" element={<Suspense fallback={null}><ProfilePage /></Suspense>} />
        <Route path="/status" element={<Suspense fallback={null}><StatusPage /></Suspense>} />
        <Route path="/status/:slug" element={<Suspense fallback={null}><StatusPage /></Suspense>} />
        <Route path="/privacy" element={<Suspense fallback={null}><LegalPage kind="privacy" /></Suspense>} />
        <Route path="/terms" element={<Suspense fallback={null}><LegalPage kind="terms" /></Suspense>} />
        <Route path="/disclaimer" element={<Suspense fallback={null}><LegalPage kind="disclaimer" /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!bare && <AppFooter />}
      <LoginModal open={loginOpen} redirect={loginRedirect}
        onClose={closeLogin}
        onDone={() => { const r = loginRedirect; closeLogin(); if (r && r !== location.pathname) navigate(r) }} />
      <TourOverlay />
      <AuthTransition />
      <Toaster theme={resolvedTheme} />
      <GlassLibAuto />
    </TooltipProvider>
  )
}

export default function App() {
  // 双入口：直连根路径 basename=/；fnOS 网关 /app/geeknav 运行时识别。
  // basename 不能带尾斜杠，否则 stripBasename 返回 null、路由全不匹配只剩背景。
  return (
    <BrowserRouter basename={appBase() || '/'}>
      <Shell />
    </BrowserRouter>
  )
}
