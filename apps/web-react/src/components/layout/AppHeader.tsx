'use client'
import { useState, type ComponentType } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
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
import LoginModal from '@/components/auth/LoginModal'
import AiAccessDialog from '@/components/profile/AiAccessDialog'
import * as authApi from '@/api/auth'
import { useT, type MsgKey } from '@/lib/i18n'
import SiteLogo from '@/components/common/SiteLogo'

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
  const [loginOpen, setLoginOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  // 点登录先弹选择框（统一账号/本站账号/Google/GitHub/Passkey），不直接跳转
  const openLogin = () => setLoginOpen(true)

  const entries = allEntries.filter((e) => !e.feature || features[e.feature])
  const isActive = (to: string) => (to === '/' ? location.pathname === '/' : location.pathname.startsWith(to))
  // 菜单选中滑块：与布局分段切换同款滑动指示（layoutId 跨路由平滑移动）
  const reduceMotion = useReducedMotion()
  const pillTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 500, damping: 40, mass: 0.8 }

  const avatar = (
    <Avatar className="size-[32px] rounded-md border border-border">
      {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" className="object-cover" />}
      <AvatarFallback className="rounded-md bg-foreground text-[15px] font-bold text-background">
        {(user?.nickname || 'U').slice(0, 1).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  )

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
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

        <div className="flex min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-md:hidden">
          {entries.map((e) => (
            <NavLink key={e.to} to={e.to}
              className={`relative inline-flex min-h-9 items-center justify-center rounded-md px-3 py-1.5 text-[13.5px] whitespace-nowrap transition-colors duration-300 ${isActive(e.to) ? 'font-medium text-background' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}>
              {isActive(e.to) && (
                <motion.span aria-hidden data-nav-pill="header" layoutId="header-nav-pill" initial={false}
                  transition={pillTransition}
                  className="absolute inset-0 rounded-md bg-foreground" />
              )}
              <span className="relative z-[1] inline-flex items-center gap-1.5">
                <e.icon size={15} strokeWidth={2} />{labelOf(e.label)}
              </span>
            </NavLink>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {/* v2：顶栏 AI 接入改黑白描边，去掉彩虹流光边框（弹窗内按钮的 ai-accent-btn 不动） */}
          <Button type="button" variant="outline" aria-label="AI 接入" data-tour="ai"
            className="min-h-9 gap-1.5 border-border-strong bg-transparent px-3 py-1.5 font-medium hover:bg-surface-2 max-md:px-2.5"
            onClick={() => { if (isLoggedIn) setAiOpen(true); else openLogin() }}>
            <Bot size={17} strokeWidth={2} className="max-md:hidden" />
            <span>AI 接入</span>
          </Button>
          <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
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
            <DropdownMenu>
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
            <Button type="button" onClick={openLogin}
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
              <NavLink key={e.to} to={e.to} onClick={() => setDrawerOpen(false)}
                className={`relative flex min-h-11 items-center rounded-md px-3 py-2 text-[15px] font-[550] transition-colors duration-300 ${isActive(e.to) ? 'font-semibold text-background' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}>
                {isActive(e.to) && (
                  <motion.span aria-hidden data-nav-pill="drawer" layoutId="drawer-nav-pill" initial={false}
                    transition={pillTransition}
                    className="absolute inset-0 rounded-md bg-foreground" />
                )}
                <span className="relative z-[1] inline-flex items-center gap-2.5">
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
      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
      <AiAccessDialog open={aiOpen} onClose={() => setAiOpen(false)} />
    </header>
  )
}
