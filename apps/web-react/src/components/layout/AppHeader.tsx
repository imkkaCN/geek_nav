'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { motion, useReducedMotion } from 'motion/react'
import { Activity, Blocks, Bot, Compass, ListTodo, LogOut, Menu, NotebookPen, Settings, Sparkles, UserRound, X } from 'lucide-react'
import { siDocker } from 'simple-icons'
import { useAuthStore, useIsLoggedIn } from '@/stores/auth'
import { useSettingsStore, type FeatureKey } from '@/stores/settings'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import SettingsMenu from './SettingsMenu'
import { openLogin } from '@/stores/login'
import { useTourStore } from '@/stores/tour'
import AiAccessDialog from '@/components/profile/AiAccessDialog'
import * as authApi from '@/api/auth'
import { useT, type MsgKey } from '@/lib/i18n'
import SiteLogo from '@/components/common/SiteLogo'
import LiquidGlassLayer, { liquidLibEnabled } from '@/components/feature/LiquidGlassLayer'

type NavIcon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
// Docker 鲸鱼（simple-icons siDocker；v16 起品牌图已换造型，故依赖锁 ^15 保鲸鱼）
function DockerIcon({ size = 15, className }: { size?: number; strokeWidth?: number; className?: string }) {
  const s = size + 3
  return (
    <svg role="img" aria-hidden="true" viewBox="0 0 24 24" width={s} height={s} fill="currentColor" className={className}>
      <path d={siDocker.path} />
    </svg>
  )
}

interface NavEntry { to: string; label: MsgKey | 'Docker' | 'Skill'; feature?: FeatureKey; icon: NavIcon }
const allEntries: NavEntry[] = [
  { to: '/', label: 'nav', icon: Compass },
  { to: '/docker', label: 'Docker', feature: 'docker', icon: DockerIcon },
  { to: '/monitor', label: 'monitor', feature: 'monitor', icon: Activity },
  { to: '/prompts', label: 'prompts', feature: 'prompts', icon: Sparkles },
  { to: '/skills', label: 'Skill', feature: 'skills', icon: Blocks },
  { to: '/notes', label: 'notes', feature: 'notes', icon: NotebookPen },
  { to: '/todos', label: 'todos', feature: 'todos', icon: ListTodo },
]

const iconBtn = 'size-10 border border-transparent text-muted-foreground hover:border-border hover:bg-surface-2 hover:text-foreground'

export default function AppHeader() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const isLoggedIn = useIsLoggedIn()
  const features = useSettingsStore((s) => s.features)
  const siteTitle = useSettingsStore((s) => s.siteTitle)
  const t = useT()
  const brand = siteTitle.trim() || t('home')
  const labelOf = (l: NavEntry['label']) => (l === 'Docker' || l === 'Skill' ? l : t(l))
  const location = useLocation()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  // 抽屉菜单按压效果：按下放大+底色，松手/移开还原（同气泡菜单的按压感）
  const [drawerPressed, setDrawerPressed] = useState<string | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  // 菜单栏自动隐藏：默认收起，顶边/把手/下拉/上滑唤出；弹框与引导期间保持显示
  const autoHide = useSettingsStore((s) => s.autoHideHeader)
  const showAiAccess = useSettingsStore((s) => s.showAiAccess)
  const glassOn = useSettingsStore((s) => s.liquidGlass)
  const tourPhase = useTourStore((s) => s.phase)
  const [barVisible, setBarVisible] = useState(true)
  const hideTimer = useRef<number | undefined>(undefined)
  const headerRef = useRef<HTMLElement>(null)
  const overlayOpen = settingsOpen || drawerOpen || aiOpen || accountOpen
  const overlayOpenRef = useRef(overlayOpen)
  overlayOpenRef.current = overlayOpen
  const barShown = !autoHide || barVisible || overlayOpen || tourPhase !== 'idle'
  const clearHide = useCallback(() => window.clearTimeout(hideTimer.current), [])
  const scheduleHide = useCallback((delay = 700) => {
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => {
      // 弹框/下拉开着就不收（登录框、确认框等全局弹层一并兜住）；
      // tooltip 不算阻塞（监控等页的悬停提示不能把顶栏钉住）
      const blocking = document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]')
        || [...document.querySelectorAll('[data-radix-popper-content-wrapper]')]
          .some((w) => w.querySelector('[data-state="open"]:not([role="tooltip"])'))
      if (blocking) { scheduleHide(800); return }
      // 只有键盘焦点（:focus-visible）才保持显示。触摸点抽屉切页后 Radix 会把
      // 焦点还给顶栏汉堡按钮，若按普通焦点判断，计时会被无限顺延、顶栏永不收起
      const ae = document.activeElement
      if (ae && headerRef.current?.contains(ae) && ae.matches(':focus-visible')) { scheduleHide(800); return }
      setBarVisible(false)
    }, delay)
  }, [])
  const showBar = useCallback((autoRehide?: number) => {
    window.clearTimeout(hideTimer.current)
    setBarVisible(true)
    if (autoRehide) scheduleHide(autoRehide)
  }, [scheduleHide])

  // 开启/弹框关闭/引导结束 -> 延迟收起；关闭功能 -> 常显
  useEffect(() => {
    if (!autoHide) { setBarVisible(true); return }
    if (overlayOpen || tourPhase !== 'idle') { setBarVisible(true); clearHide(); return }
    scheduleHide(900)
    return clearHide
  }, [autoHide, overlayOpen, tourPhase, scheduleHide, clearHide])
  // 路由切换短暂露面给反馈，随后收起
  const firstRoute = useRef(true)
  useEffect(() => {
    if (firstRoute.current) { firstRoute.current = false; return }
    if (autoHide && tourPhase === 'idle') {
      // 切页后清掉顶栏残留焦点（抽屉/菜单点击留下的），避免焦点检查顺延收起
      const ae = document.activeElement as HTMLElement | null
      if (ae && headerRef.current?.contains(ae) && !ae.matches(':focus-visible')) ae.blur()
      showBar(1500)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])
  // 自动隐藏：内容随顶栏同步平移（FLIP，同 240ms ease-out），菜单收起
  // 内容平滑上移不留空白，唤出同步下移，一气呵成无两段跳。
  // 动画期 .page/footer 用 transform 平移（不重排），落定后移除
  // transform 并切换 padding-top 定版，常态 fixed 元素定位不受影响。
  const prevShown = useRef<boolean | null>(null)
  const shiftTimer = useRef<number | undefined>(undefined)
  useEffect(() => {
    const body = document.body
    body.classList.toggle('nav-autohide', autoHide)
    const targets = () => [...document.querySelectorAll<HTMLElement>('main.page, footer')]
    const clearShift = () => targets().forEach((el) => el.classList.remove('page-shift', 'page-shift-anim'))
    window.clearTimeout(shiftTimer.current)
    if (!autoHide) {
      body.classList.remove('nav-bar-hidden')
      clearShift()
      prevShown.current = null
      return
    }
    const shown = barShown
    const prev = prevShown.current
    prevShown.current = shown
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prev === null || prev === shown || reduced) {
      body.classList.toggle('nav-bar-hidden', !shown)
      clearShift()
      return
    }
    if (shown) {
      // 唤出：先 transform 抵消 padding 增量（视觉不动），再动画回 0
      targets().forEach((el) => el.classList.add('page-shift'))
      body.classList.remove('nav-bar-hidden')
      void document.body.offsetHeight
      targets().forEach((el) => el.classList.add('page-shift-anim'))
      requestAnimationFrame(() => targets().forEach((el) => el.classList.remove('page-shift')))
      shiftTimer.current = window.setTimeout(clearShift, 280)
    } else {
      // 收起：先 transform 上移，落定后 padding 收小定版（视觉不动）
      targets().forEach((el) => el.classList.add('page-shift-anim'))
      requestAnimationFrame(() => targets().forEach((el) => el.classList.add('page-shift')))
      shiftTimer.current = window.setTimeout(() => {
        body.classList.add('nav-bar-hidden')
        clearShift()
      }, 260)
    }
    return () => window.clearTimeout(shiftTimer.current)
  }, [autoHide, barShown])
  useEffect(() => () => document.body.classList.remove('nav-autohide', 'nav-bar-hidden'), [])
  useEffect(() => {
    if (headerRef.current) (headerRef.current as HTMLElement & { inert: boolean }).inert = autoHide && !barShown
  }, [autoHide, barShown])

  useEffect(() => {
    if (!autoHide) return
    let lastY = window.scrollY
    let touchY: number | null = null
    let touchX = 0
    const coarse = () => matchMedia('(pointer: coarse)').matches || window.innerWidth < 768
    const onMouseMove = (e: MouseEvent) => {
      // 仅精细指针（真鼠标）走顶边唤出；触摸合成的 mousemove 不能重置计时
      if (!coarse() && e.clientY <= 10) showBar() // PC 鼠标到顶边滑出；收起走 mouseleave 计时
    }
    const onScroll = () => {
      const y = window.scrollY
      if (coarse()) {
        // 只在「回到顶部」的那一下唤出；停在顶部时页面轮询/重排触发的
        // scroll 事件不能反复重置收起计时（监控页 5 秒轮询即此类）
        if (y <= 4 && lastY > 4) showBar(3000)
        else if (y - lastY > 8 && !overlayOpenRef.current) { clearHide(); setBarVisible(false) } // 上滑隐藏
        else if (lastY - y > 8) showBar(3000) // 下滑显示
      }
      lastY = y
    }
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? null
      touchX = e.touches[0]?.clientX ?? 0
    }
    const onTouchMove = (e: TouchEvent) => {
      if (touchY == null) return
      const dy = (e.touches[0]?.clientY ?? touchY) - touchY
      // 页面一屏不滚/已在顶部时下拉也唤出（不依赖 scroll 事件）
      if (dy > 28 && window.scrollY <= 2) { showBar(3000); touchY = null }
    }
    const onTouchEnd = (e: TouchEvent) => {
      // 点顶部区域显示（把手条之外的大范围兜底）
      const t = e.changedTouches[0]
      if (touchY != null && touchY <= 28 && t && Math.abs(t.clientY - touchY) < 12
        && Math.abs(t.clientX - touchX) < 12) showBar(3000)
      touchY = null
    }
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
    }
  }, [autoHide, showBar, scheduleHide, clearHide])
  // 点登录先弹选择框（统一账号/本站账号/Google/GitHub/Passkey），不直接跳转；弹框全局统一渲染

  const entries = allEntries.filter((e) => !e.feature || features[e.feature])
  const isActive = (to: string) => (to === '/' ? location.pathname === '/' : location.pathname.startsWith(to))
  // 抽屉选中滑块（layoutId 跨路由平滑移动）
  const reduceMotion = useReducedMotion()
  const pillTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 500, damping: 40, mass: 0.8 }
  // 顶栏菜单液态气泡（参考 iOS 液态玻璃标签栏）：按住选中项放大成
  // 玻璃气泡（scale+折射亮边），拖动跟手、最近项文字翻色，松手吸附切换；
  // 点按照常。气泡自绘定位（left/width 过渡），常态为实心选中块。
  const navigate = useNavigate()
  const navBoxRef = useRef<HTMLDivElement>(null)
  const navItemRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const [navPill, setNavPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [navDrag, setNavDrag] = useState<{ cx: number; nearest: number } | null>(null)
  const navDragRef = useRef<{ id: number; startX: number; moved: boolean } | null>(null)
  const suppressNavClick = useRef(false)
  const activeIdx = entries.findIndex((e) => isActive(e.to))
  const navGeom = useCallback((i: number) => {
    const el = navItemRefs.current[i]
    return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, cx: el.offsetLeft + el.offsetWidth / 2 } : null
  }, [])
  const syncNavPill = useCallback(() => {
    const g = activeIdx >= 0 ? navGeom(activeIdx) : null
    // 法律/个人中心/状态等页无菜单项选中：必须清掉白色选中块，
    // 否则它停在上一页位置，灰色未选中文字压白底发灰看不清
    // （拖动中不清，按压气泡靠它渲染）
    if (g) setNavPill(g)
    else if (!navDragRef.current) setNavPill(null)
  }, [activeIdx, navGeom])
  useLayoutEffect(syncNavPill, [syncNavPill, entries.length])
  useEffect(() => {
    const box = navBoxRef.current
    if (!box) return
    const ro = new ResizeObserver(syncNavPill)
    ro.observe(box)
    return () => ro.disconnect()
  }, [syncNavPill])
  const navNearestAt = (clientX: number) => {
    const box = navBoxRef.current!
    const x = clientX - box.getBoundingClientRect().left + box.scrollLeft
    let best = 0, bestD = Infinity
    entries.forEach((_, i) => {
      const g = navGeom(i)
      if (!g) return
      const d = Math.abs(g.cx - x)
      if (d < bestD) { bestD = d; best = i }
    })
    const first = navGeom(0), last = navGeom(entries.length - 1)
    return { index: best, cx: first && last ? Math.min(Math.max(x, first.cx), last.cx) : x }
  }
  const onNavPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!(e.target as HTMLElement).closest('a')) return
    navDragRef.current = { id: e.pointerId, startX: e.clientX, moved: false }
    navBoxRef.current?.setPointerCapture(e.pointerId)
    const n = navNearestAt(e.clientX)
    // 无选中页（法律等）选中块已清，按压时先种一个，气泡照常出现
    if (!navPill) {
      const g = navGeom(n.index)
      if (g) setNavPill(g)
    }
    setNavDrag({ cx: n.cx, nearest: n.index })
  }
  const onNavPointerMove = (e: React.PointerEvent) => {
    const d = navDragRef.current
    if (!d || e.pointerId !== d.id) return
    if (Math.abs(e.clientX - d.startX) > 3) d.moved = true
    const n = navNearestAt(e.clientX)
    setNavDrag({ cx: n.cx, nearest: n.index })
  }
  const endNavDrag = (e: React.PointerEvent) => {
    const d = navDragRef.current
    if (!d || e.pointerId !== d.id) return
    navDragRef.current = null
    const { index } = navNearestAt(e.clientX)
    setNavDrag(null)
    const target = entries[index]
    if (target && index !== activeIdx) {
      suppressNavClick.current = true
      const g = navGeom(index)
      if (g) setNavPill(g) // 先吸附，路由变化后 layout effect 再校准
      navigate(target.to)
    } else if (d.moved) {
      suppressNavClick.current = true // 拖回原位别触发点击
    }
  }
  const navDragGeom = navDrag ? navGeom(navDrag.nearest) : null

  const avatar = (
    <Avatar className="size-[32px] rounded-md border border-border">
      {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" className="object-cover" />}
      <AvatarFallback className="rounded-md bg-foreground text-[15px] font-bold text-background">
        {(user?.nickname || 'U').slice(0, 1).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  )

  return (
    <>
    {/* 自动隐藏收起时的顶部把手：一屏不滚也能点它唤出菜单栏 */}
    {autoHide && !barShown && (
      <button type="button" aria-label="显示菜单栏" onClick={() => showBar(3000)}
        className="fixed inset-x-0 top-0 z-[60] mx-auto flex h-6 w-28 items-start justify-center pt-1">
        <span aria-hidden className="h-1.5 w-16 rounded-b-md bg-foreground/30" />
      </button>
    )}
    <header ref={headerRef}
      onMouseEnter={() => {
        if (!autoHide) return
        // 触摸设备合成 mouseenter 后没有 mouseleave，必须自带收起计时；
        // 真鼠标悬停期间保持显示，移开走 mouseleave
        if (matchMedia('(pointer: coarse)').matches || window.innerWidth < 768) showBar(3000)
        else showBar()
      }}
      onMouseLeave={() => { if (autoHide && !overlayOpen) scheduleHide(600) }}
      onFocus={(e) => {
        if (!autoHide) return
        // 键盘焦点保持显示；触摸/点击留下的普通焦点自带计时，避免钉住顶栏
        if ((e.target as HTMLElement).matches(':focus-visible')) showBar()
        else showBar(3000)
      }}
      className={`fixed inset-x-0 top-0 z-50 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md transition-[translate,transform,opacity] duration-[240ms] ease-out motion-reduce:transition-none ${liquidLibEnabled && glassOn ? 'has-liquid-lib' : ''} ${barShown ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-full opacity-0'}`}>
      <LiquidGlassLayer cornerRadius={0} displacementScale={40} />
      <nav aria-label="主导航"
        className="mx-auto flex h-14 w-full max-w-[1220px] items-center gap-2 px-4 max-md:gap-0.5 max-md:px-2">
        <Button type="button" variant="ghost" size="icon" aria-label={t('openMenu')} aria-expanded={drawerOpen}
          className={`${iconBtn} hidden max-md:inline-flex`} onClick={() => setDrawerOpen(true)}>
          <Menu size={20} />
        </Button>
        <Link to="/" aria-label={brand} className="flex min-h-11 min-w-0 shrink items-center gap-2.5 text-[15px] font-bold max-md:mr-auto">
          <SiteLogo className="size-[34px] object-contain" />
          <span data-no-i18n data-site-title className="max-w-[40vw] truncate max-sm:text-[15px]">{brand}</span>
        </Link>

        <div ref={navBoxRef} data-nav-bubble-box
          onPointerDown={onNavPointerDown} onPointerMove={onNavPointerMove}
          onPointerUp={endNavDrag} onPointerCancel={endNavDrag}
          onDragStart={(e) => e.preventDefault()}
          onClickCapture={(e) => {
            if (suppressNavClick.current && e.isTrusted) { suppressNavClick.current = false; e.preventDefault(); e.stopPropagation() }
          }}
          className="relative -my-2 flex min-w-0 flex-1 touch-pan-y items-center justify-center gap-0.5 overflow-x-auto py-2 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-md:hidden">
          {navPill && (
            <span aria-hidden data-nav-pill="header" data-dragging={navDrag ? '' : undefined}
              className="pointer-events-none absolute top-0 left-0 z-0 rounded-[14px]"
              style={{
                // translate3d+will-change 提升独立合成层：顶栏 backdrop-blur 下
                // Safari 气泡滑走后旧位置会留黑弧残影（用户截图 Docker 两侧）
                transform: `translate3d(${navDrag && navDragGeom ? navDrag.cx - navDragGeom.w / 2 : navPill.x}px, ${navPill.y}px, 0) scale(${navDrag && !reduceMotion ? '1.14, 1.3' : '1, 1'})`,
                width: navDragGeom ? navDragGeom.w : navPill.w,
                height: navPill.h,
                willChange: 'transform',
                backfaceVisibility: 'hidden',
                // 松手后阴影/底色瞬时切换、只过渡位移：box-shadow 过渡在
                // Safari 会把气泡旧位置的阴影边缘残留成黑弧
                transition: reduceMotion ? 'none'
                  : navDrag ? 'width .18s ease-out, transform .12s ease-out, border-radius .18s ease-out'
                  : 'transform .35s cubic-bezier(.22,1.25,.36,1), width .35s cubic-bezier(.22,1.25,.36,1)',
                backgroundColor: navDrag ? 'rgba(165,165,178,.26)' : 'var(--foreground)',
                boxShadow: navDrag
                  ? 'inset 0 1px 0 rgba(255,255,255,.35), inset 1px 0 0 rgba(255,255,255,.12), inset -1px 0 0 rgba(255,255,255,.12), inset 0 -1px 0 rgba(0,0,0,.22), inset 2px 0 1px -1px rgba(255,96,96,.14), inset -2px 0 1px -1px rgba(96,220,255,.14), 0 12px 30px rgba(0,0,0,.32)'
                  : 'none',
                backdropFilter: navDrag ? 'blur(6px) saturate(150%)' : undefined,
                WebkitBackdropFilter: navDrag ? 'blur(6px) saturate(150%)' : undefined,
              }}>
              {navDrag && (
                <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[14px]">
                  <LiquidGlassLayer cornerRadius={14} displacementScale={26} aberrationIntensity={1} blurAmount={0.04} />
                </span>
              )}
            </span>
          )}
          {entries.map((e, i) => (
            <NavLink key={e.to} to={e.to} draggable={false}
              ref={(el) => { navItemRefs.current[i] = el }}
              className={`relative z-[1] inline-flex min-h-9 items-center justify-center rounded-md px-3 py-1.5 text-[13.5px] whitespace-nowrap transition-[color,transform] duration-200 ${navDrag
                ? navDrag.nearest === i ? 'scale-[1.08] font-semibold text-foreground' : 'text-muted-foreground'
                : isActive(e.to) ? 'font-medium text-background' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}>
              <span className="relative z-[1] inline-flex items-center gap-1.5">
                <e.icon size={15} strokeWidth={2} />{labelOf(e.label)}
              </span>
            </NavLink>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {/* v2：顶栏 AI 接入改黑白描边，去掉彩虹流光边框（弹窗内按钮的 ai-accent-btn 不动） */}
          {showAiAccess && (<Button type="button" variant="outline" aria-label="AI 接入" data-tour="ai"
            className="min-h-9 gap-1.5 border-border-strong bg-transparent px-3 py-1.5 font-medium hover:bg-surface-2 max-md:px-2.5"
            onClick={() => { if (isLoggedIn) setAiOpen(true); else openLogin() }}>
            <Bot size={17} strokeWidth={2} className="max-md:hidden" />
            <span>AI 接入</span>
          </Button>)}
          {/* modal：设置打开时底部页面不可点/不可滚，焦点陷在面板内（语言下拉 modal=false 靠这层锁背景） */}
          <Popover modal open={settingsOpen} onOpenChange={setSettingsOpen}>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={t('settings')} data-tour="settings"
                aria-expanded={settingsOpen} className={iconBtn}>
                <Settings size={19} strokeWidth={1.8}
                  className={`transition-transform duration-300 [transition-timing-function:cubic-bezier(.34,1.4,.64,1)] motion-reduce:transition-none ${settingsOpen ? 'rotate-[120deg]' : ''}`} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" sideOffset={10} collisionPadding={10}
              className="max-h-[calc(100dvh-100px)] w-[min(338px,calc(100vw-20px))] overflow-y-auto overscroll-contain rounded-[14px] p-4 backdrop-blur-xl backdrop-saturate-150">
              <SettingsMenu onClose={() => setSettingsOpen(false)} />
            </PopoverContent>
          </Popover>

          {isLoggedIn ? (
            <DropdownMenu open={accountOpen} onOpenChange={setAccountOpen}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" aria-label={t('account')}
                  className="size-10 hover:bg-surface-2">
                  {avatar}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={10} aria-label="账号" className="min-w-[176px] backdrop-blur-xl">
                <DropdownMenuItem asChild>
                  <Link to="/profile"><UserRound />{t('profile')}</Link>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { void logout() }}>
                  <LogOut />{t('logout')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button type="button" onClick={() => openLogin()}
              className="min-h-9 px-3.5 py-1.5 font-medium">
              {t('login')}
            </Button>
          )}
        </div>
      </nav>
 

      {/* 手机抽屉：shadcn Sheet（animate-ui motion 滑入） */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" aria-label="菜单" showCloseButton={false}
          className="w-[min(300px,84vw)] gap-1.5 border-r border-border bg-[var(--bg-2)] px-3.5 pt-[calc(14px+env(safe-area-inset-top))] pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2.5 border-b border-border px-1 pt-0.5 pb-3">
            <SiteLogo className="size-[34px] object-contain" />
            <SheetTitle data-no-i18n data-site-title className="min-w-0 truncate text-[15px]">{brand}</SheetTitle>
            <SheetDescription className="sr-only">主导航菜单</SheetDescription>
            <span className="flex-1" />
            <Button type="button" variant="ghost" size="icon" aria-label={t('closeMenu')} className={iconBtn}
              onClick={() => setDrawerOpen(false)}>
              <X size={19} />
            </Button>
          </div>
          <nav aria-label="抽屉菜单" className="flex flex-col gap-0.5 overflow-y-auto pt-2.5 [scrollbar-width:thin]">
            {entries.map((e) => (
              <NavLink key={e.to} to={e.to} draggable={false}
                onClick={() => { setDrawerPressed(null); setDrawerOpen(false) }}
                onPointerDown={() => setDrawerPressed(e.to)}
                onPointerUp={() => setDrawerPressed(null)}
                onPointerLeave={() => setDrawerPressed(null)}
                onPointerCancel={() => setDrawerPressed(null)}
                onContextMenu={(ev) => ev.preventDefault()}
                style={{ WebkitTouchCallout: 'none' }}
                className={`relative flex min-h-11 items-center rounded-md px-3 py-2 text-[15px] font-[550] select-none transition-[color,background-color,transform] duration-200 ${drawerPressed === e.to ? 'scale-[1.03] ' : ''}${isActive(e.to) ? 'font-semibold text-background' : drawerPressed === e.to ? 'bg-surface-2 text-foreground' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}>
                {isActive(e.to) && (
                  <motion.span aria-hidden data-nav-pill="drawer" layoutId="drawer-nav-pill" initial={false}
                    transition={pillTransition}
                    animate={{ scale: drawerPressed === e.to && !reduceMotion ? 1.05 : 1 }}
                    className="absolute inset-0 rounded-md bg-foreground" />
                )}
                <span className={`relative z-[1] inline-flex items-center gap-2.5 transition-transform duration-200 ${drawerPressed === e.to ? 'scale-[1.04] font-semibold' : ''}`}>
                  <e.icon size={17} strokeWidth={2} />{labelOf(e.label)}
                </span>
              </NavLink>
            ))}
          </nav>
          <div className="mt-auto border-t border-border pt-3">
            {isLoggedIn ? (
              <Link to="/profile" onClick={() => setDrawerOpen(false)}
                className="flex min-h-11 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13.5px] hover:bg-surface-2">
                {avatar}
                <span className="min-w-0 flex-1 truncate font-semibold">{user?.nickname || t('profile')}</span>
                <span className="text-muted-foreground">{t('profile')}</span>
              </Link>
            ) : (
              <Button className="min-h-12 w-full"
                onClick={() => { setDrawerOpen(false); openLogin() }}>
                {t('loginRegister')}
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <AiAccessDialog open={aiOpen} onClose={() => setAiOpen(false)} />
    </header>
    </>
  )
}
