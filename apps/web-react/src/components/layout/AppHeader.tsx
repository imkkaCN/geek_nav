'use client'
import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { Menu, Settings, X } from 'lucide-react'
import { useAuthStore, useIsAdmin, useIsLoggedIn } from '@/stores/auth'
import { useSettingsStore, type FeatureKey } from '@/stores/settings'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import SettingsMenu from './SettingsMenu'
import LoginModal from '@/components/auth/LoginModal'
import { useT, type MsgKey } from '@/lib/i18n'
import SiteLogo from '@/components/common/SiteLogo'

interface NavEntry { to: string; label: MsgKey | 'Docker' | 'Skill'; feature?: FeatureKey }
const allEntries: NavEntry[] = [
  { to: '/', label: 'nav' },
  { to: '/docker', label: 'Docker', feature: 'docker' },
  { to: '/monitor', label: 'monitor', feature: 'monitor' },
  { to: '/prompts', label: 'prompts', feature: 'prompts' },
  { to: '/skills', label: 'Skill', feature: 'skills' },
  { to: '/notes', label: 'notes', feature: 'notes' },
  { to: '/todos', label: 'todos', feature: 'todos' },
]

const iconBtn = 'hit-44 grid size-10 cursor-pointer place-items-center rounded-md border border-transparent text-muted-foreground hover:border-border hover:bg-surface-2 hover:text-foreground'
const menuItem = 'flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13.5px] text-muted-foreground hover:bg-surface-2 hover:text-foreground'

export default function AppHeader() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const isLoggedIn = useIsLoggedIn()
  const isAdmin = useIsAdmin()
  const features = useSettingsStore((s) => s.features)
  const siteTitle = useSettingsStore((s) => s.siteTitle)
  const t = useT()
  const brand = siteTitle.trim() || t('home')
  const labelOf = (l: NavEntry['label']) => (l === 'Docker' || l === 'Skill' ? l : t(l))
  const location = useLocation()
  const navigate = useNavigate()
  const [openMenu, setOpenMenu] = useState<'settings' | 'avatar' | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)

  const entries = allEntries.filter((e) => !e.feature || features[e.feature])
  const isActive = (to: string) => (to === '/' ? location.pathname === '/' : location.pathname.startsWith(to))

  useEffect(() => { setDrawerOpen(false); setOpenMenu(null) }, [location.pathname])
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-menu-root]')) setOpenMenu(null)
    }
    document.addEventListener('click', onDocClick)
    return () => {
      document.removeEventListener('click', onDocClick)
    }
  }, [])
  const toggle = (m: 'settings' | 'avatar') => setOpenMenu(openMenu === m ? null : m)
  const avatar = user?.avatarUrl
    ? <img src={user.avatarUrl} alt="" className="size-[32px] rounded-md border border-border object-cover" />
    : (
      <span className="grid size-[32px] place-items-center rounded-md bg-foreground text-[15px] font-bold text-background">
        {(user?.nickname || 'U').slice(0, 1).toUpperCase()}
      </span>
    )

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <nav aria-label="主导航"
        className="mx-auto flex h-14 w-full max-w-[1220px] items-center gap-2 px-4 max-md:gap-0.5 max-md:px-2">
        <button type="button" aria-label={t('openMenu')} aria-expanded={drawerOpen}
          className={`${iconBtn} hidden max-md:grid`} onClick={() => setDrawerOpen(true)}>
          <Menu size={20} />
        </button>
        <Link to="/" aria-label={brand} className="flex min-h-11 min-w-0 shrink items-center gap-2.5 text-[15px] font-bold max-md:mr-auto">
          <SiteLogo className="size-[34px] object-contain" />
          <span data-no-i18n data-site-title className="max-w-[40vw] truncate max-sm:text-[15px]">{brand}</span>
        </Link>

        <div className="flex min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-md:hidden">
          {entries.map((e) => (
            <NavLink key={e.to} to={e.to}
              className={`inline-flex min-h-9 items-center justify-center rounded-md px-3 py-1.5 text-[13.5px] whitespace-nowrap ${isActive(e.to) ? 'bg-foreground font-medium text-background' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}>
              {labelOf(e.label)}
            </NavLink>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <div className="relative" data-menu-root>
            <button type="button" aria-label={t('settings')} aria-expanded={openMenu === 'settings'}
              className={iconBtn} onClick={() => toggle('settings')}>
              <Settings size={19} strokeWidth={1.8}
                className={`transition-transform duration-300 [transition-timing-function:cubic-bezier(.34,1.4,.64,1)] motion-reduce:transition-none ${openMenu === 'settings' ? 'rotate-[120deg]' : ''}`} />
            </button>
            {openMenu === 'settings' && <SettingsMenu onClose={() => setOpenMenu(null)} />}
          </div>

          {isLoggedIn ? (
            <div className="relative" data-menu-root>
              <button type="button" aria-label={t('account')} aria-expanded={openMenu === 'avatar'}
                className="hit-44 grid size-10 cursor-pointer place-items-center rounded-md hover:bg-surface-2"
                onClick={() => toggle('avatar')}>
                {avatar}
              </button>
              {openMenu === 'avatar' && (
                <div role="menu" aria-label="账号"
                  className="absolute top-[calc(100%+10px)] right-0 z-[60] min-w-[216px] rounded-lg border border-border bg-popover p-1.5 shadow-[var(--shadow),var(--inner-hl)] backdrop-blur-xl animate-in fade-in-0 slide-in-from-top-1 duration-150">
                  <div className="px-2.5 pt-2 pb-1 text-[12.5px] text-faint">
                    {user?.nickname}
                    {user?.email && <span> · {user.email}</span>}
                  </div>
                  <Link to="/profile" className={menuItem} onClick={() => setOpenMenu(null)}>{t('profile')}</Link>
                  <Link to="/profile#servers" className={menuItem} onClick={() => setOpenMenu(null)}>{t('myServers')}</Link>
                  {isAdmin && (
                    <Link to="/admin" className={menuItem} onClick={() => setOpenMenu(null)}>{t('admin')}</Link>
                  )}
                  <div className="mx-1 my-1.5 h-px bg-border" />
                  <button type="button" className={menuItem}
                    onClick={() => { setOpenMenu(null); void logout().then(() => navigate('/login')) }}>
                    {t('logout')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button type="button" onClick={() => setLoginOpen(true)}
              className="inline-flex min-h-9 cursor-pointer items-center rounded-md bg-foreground px-3.5 py-1.5 text-[13.5px] font-medium whitespace-nowrap text-background hover:opacity-85">
              {t('login')}
            </button>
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
            <button type="button" aria-label={t('closeMenu')} className={iconBtn}
              onClick={() => setDrawerOpen(false)}>
              <X size={19} />
            </button>
          </div>
          <nav aria-label="抽屉菜单" className="flex flex-col gap-0.5 overflow-y-auto pt-2.5 [scrollbar-width:thin]">
            {entries.map((e) => (
              <NavLink key={e.to} to={e.to} onClick={() => setDrawerOpen(false)}
                className={`flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-[15px] font-[550] ${isActive(e.to) ? 'bg-foreground font-semibold text-background' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}>
                {labelOf(e.label)}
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
                onClick={() => { setDrawerOpen(false); setLoginOpen(true) }}>
                {t('loginRegister')}
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
    </header>
  )
}
