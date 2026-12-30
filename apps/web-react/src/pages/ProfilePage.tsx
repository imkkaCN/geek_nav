'use client'
// base: shadcn/ui + animate-ui motion（Button/Input/Textarea/Badge 原语）
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { UserRound, KeyRound, Bot, Fingerprint, Bell, Globe, Database, Server, ArrowUpDown, ShieldCheck, ChevronUp, ChevronRight, Settings, Users, ScrollText, LogIn, Mail } from 'lucide-react'
import { useAuthStore, useIsAdmin, useIsLoggedIn } from '@/stores/auth'
import { useTourDemo, useTourStore } from '@/stores/tour'
import { demoServers } from '@/api/demo'
import * as authApi from '@/api/auth'
import { toast } from '@/components/common/toast'
import { Field, textareaClass } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import AvatarCropModal from '@/components/profile/AvatarCropModal'
import ServerManager from '@/components/profile/ServerManager'
import BackupPanel from '@/components/profile/BackupPanel'
import AiAccessDialog from '@/components/profile/AiAccessDialog'
import ChannelManager from '@/components/ops/ChannelManager'
import PasskeyManager from '@/components/profile/PasskeyManager'
import AccountCenter from '@/components/profile/AccountCenter'
import { AlertPanel, RetentionPanel } from '@/components/ops/MonitorPanels'
import { openLogin } from '@/stores/login'
import { SiteSettings, AuthSettingsPanel, AdminUsersPanel, AdminAuditPanel } from '@/pages/AdminPage'
import { Spinner } from '@/components/ops/shared'
import { cn } from '@/lib/utils'
import SiteLogo from '@/components/common/SiteLogo'
import LiquidGlassLayer from '@/components/feature/LiquidGlassLayer'

/**
 * 右侧面板壳。必须定义在组件外：定义在 ProfilePage 内部时每次 setState 都是新组件类型，
 * React 会卸载重挂整个子树，输入框每敲一个字就失去焦点（修改密码/资料 bug）。
 */
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="nav-card-surface w-full min-w-0 flex-1 p-4">
      <h2 className="mb-3 text-[16px] font-semibold">{title}</h2>
      {children}
    </section>
  )
}

interface ProfileMenuItem { id: string; label: string; icon: ComponentType<{ className?: string }> }

/**
 * 个人中心左菜单液态气泡（同顶栏菜单）：按住选中块放大成玻璃气泡，
 * 纵向拖动跟手、最近项文字翻色放大，松手吸附切换；点按/键盘照常。
 * 气泡自绘定位（offset 布局坐标），常态为实心选中块；管理员子项
 * 展开时一并参与拖动，收起且当前在管理员页时气泡落在「管理员」行。
 * 纵向拖动与页面滚动冲突，菜单区 touch-none（从菜单外仍可滚页）。
 */
function ProfileMenu({ items, adminItems, adminOpen, onAdminToggle, active, onPick }: {
  items: ProfileMenuItem[]
  adminItems?: ProfileMenuItem[]
  adminOpen?: boolean
  onAdminToggle?: () => void
  active: string
  onPick: (id: string) => void
}) {
  const navRef = useRef<HTMLElement>(null)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())
  const adminToggleRef = useRef<HTMLButtonElement>(null)
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [drag, setDrag] = useState<{ cy: number; nearest: string } | null>(null)
  const dragRef = useRef<{ id: number; startY: number; moved: boolean; activeBefore: string } | null>(null)
  const suppressClick = useRef(false)
  const reduce = useState(() => typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches)[0]
  const adminIds = adminItems?.map((m) => m.id) ?? []
  const visibleIds = [...items.map((m) => m.id), ...(adminOpen ? adminIds : [])]

  const geom = useCallback((el: HTMLElement | null | undefined) => el
    ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, cy: el.offsetTop + el.offsetHeight / 2 }
    : null, [])
  const syncPill = useCallback(() => {
    const el = visibleIds.includes(active) ? itemRefs.current.get(active) : adminToggleRef.current
    const g = geom(el)
    if (g) setPill(g)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, adminOpen, items.length, adminIds.length, geom])
  useLayoutEffect(syncPill, [syncPill])
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const ro = new ResizeObserver(syncPill)
    ro.observe(nav)
    itemRefs.current.forEach((el) => ro.observe(el))
    let live = true
    document.fonts?.ready.then(() => { if (live) syncPill() })
    return () => { live = false; ro.disconnect() }
  }, [syncPill])

  const nearestAt = (clientY: number) => {
    const nav = navRef.current!
    const y = clientY - nav.getBoundingClientRect().top + nav.scrollTop
    let best = visibleIds[0], bestD = Infinity, firstCy = y, lastCy = y
    visibleIds.forEach((id, i) => {
      const g = geom(itemRefs.current.get(id))
      if (!g) return
      if (i === 0) firstCy = g.cy
      lastCy = g.cy
      const d = Math.abs(g.cy - y)
      if (d < bestD) { bestD = d; best = id }
    })
    return { id: best, cy: Math.min(Math.max(y, firstCy), lastCy) }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!(e.target as HTMLElement).closest('[data-profile-menu-item]')) return
    dragRef.current = { id: e.pointerId, startY: e.clientY, moved: false, activeBefore: active }
    navRef.current?.setPointerCapture(e.pointerId)
    const n = nearestAt(e.clientY)
    setDrag({ cy: n.cy, nearest: n.id })
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.id) return
    if (Math.abs(e.clientY - d.startY) > 3) d.moved = true
    const n = nearestAt(e.clientY)
    setDrag({ cy: n.cy, nearest: n.id })
  }
  const endDrag = (e: React.PointerEvent, commit: boolean) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.id) return
    dragRef.current = null
    const { id } = nearestAt(e.clientY)
    setDrag(null)
    if (!commit) { suppressClick.current = true; return }
    if (d.moved || id !== d.activeBefore) suppressClick.current = true
    const g = geom(itemRefs.current.get(id))
    if (g) setPill(g) // 先吸附，active 变化后 layout effect 再校准
    if (id !== active) onPick(id)
  }
  const dragGeom = drag ? geom(itemRefs.current.get(drag.nearest)) : null

  const itemClass = (id: string, indent = false) => cn(
    'relative z-[1] flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] whitespace-nowrap transition-[color,background-color,transform] duration-200',
    indent && 'pl-9 text-muted-foreground max-md:pl-2.5',
    drag
      ? drag.nearest === id
        ? 'scale-[1.03] bg-transparent font-semibold text-foreground max-md:border-transparent'
        : 'bg-transparent text-muted-foreground max-md:border-transparent'
      : active === id
        ? cn('font-semibold text-primary-foreground', !pill && 'bg-primary')
        : cn('hover:bg-surface-2', indent && 'hover:text-foreground'),
    'max-md:border max-md:border-border max-md:px-4 max-md:py-3.5 max-md:text-[14px]',
    // 手机每行是卡片底：选中/拖动时让位给气泡，其余保留卡片底
    !drag && active !== id && 'max-md:bg-card',
  )
  const renderItem = (m: ProfileMenuItem, indent = false) => (
    <button key={m.id} type="button" data-profile-menu-item={m.id}
      ref={(el) => { if (el) itemRefs.current.set(m.id, el); else itemRefs.current.delete(m.id) }}
      aria-current={active === m.id ? 'page' : undefined}
      onClick={() => onPick(m.id)} className={itemClass(m.id, indent)}>
      <m.icon className="size-4 shrink-0" />{m.label}
      {!indent && <ChevronRight className="ml-auto hidden size-4 shrink-0 text-muted-foreground max-md:block" />}
    </button>
  )

  return (
    <nav ref={navRef} aria-label="个人中心菜单" data-profile-menu
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, true)} onPointerCancel={(e) => endDrag(e, false)}
      onDragStart={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        if (suppressClick.current && e.isTrusted) { suppressClick.current = false; e.preventDefault(); e.stopPropagation() }
      }}
      className="relative flex touch-none flex-col gap-0.5 select-none max-md:gap-2">
      {pill && (
        <span aria-hidden data-nav-pill="profile" data-dragging={drag ? '' : undefined}
          className="pointer-events-none absolute top-0 left-0 z-0 rounded-[14px]"
          style={{
            transform: `translate3d(${drag && dragGeom ? dragGeom.x : pill.x}px, ${drag && dragGeom ? drag.cy - dragGeom.h / 2 : pill.y}px, 0) scale(${drag && !reduce ? '1.04, 1.2' : '1, 1'})`,
            width: dragGeom ? dragGeom.w : pill.w,
            height: dragGeom ? dragGeom.h : pill.h,
            willChange: 'transform',
            backfaceVisibility: 'hidden',
            // 松手后阴影/底色瞬时切换、只过渡位移（同顶栏，防 Safari 残影）
            transition: reduce ? 'none'
              : drag ? 'height .18s ease-out, transform .12s ease-out, border-radius .18s ease-out'
              : 'transform .35s cubic-bezier(.22,1.25,.36,1), width .35s cubic-bezier(.22,1.25,.36,1), height .35s cubic-bezier(.22,1.25,.36,1)',
            backgroundColor: drag ? 'rgba(165,165,178,.26)' : 'var(--foreground)',
            boxShadow: drag
              ? 'inset 0 1px 0 rgba(255,255,255,.35), inset 1px 0 0 rgba(255,255,255,.12), inset -1px 0 0 rgba(255,255,255,.12), inset 0 -1px 0 rgba(0,0,0,.22), inset 2px 0 1px -1px rgba(255,96,96,.14), inset -2px 0 1px -1px rgba(96,220,255,.14), 0 12px 30px rgba(0,0,0,.32)'
              : 'none',
            backdropFilter: drag ? 'blur(6px) saturate(150%)' : undefined,
            WebkitBackdropFilter: drag ? 'blur(6px) saturate(150%)' : undefined,
          }}>
          {drag && (
            <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[14px]">
              <LiquidGlassLayer cornerRadius={14} displacementScale={26} aberrationIntensity={1} blurAmount={0.04} />
            </span>
          )}
        </span>
      )}
      {items.map((m) => renderItem(m))}
      {adminItems && (
        <div className="flex flex-col gap-0.5 max-md:gap-2">
          <button type="button" ref={adminToggleRef} onClick={onAdminToggle} aria-expanded={adminOpen}
            className={cn('relative z-[1] flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] whitespace-nowrap transition-colors',
              // 当前在管理员页且子菜单收起：气泡落在此行，文字翻色、底让位
              !adminOpen && adminIds.includes(active)
                ? 'bg-transparent font-semibold text-primary-foreground'
                : drag ? 'bg-transparent max-md:border-transparent'
                : adminOpen ? 'bg-surface-2 font-semibold' : 'hover:bg-surface-2',
              'max-md:border max-md:border-border max-md:px-4 max-md:py-3.5',
              (adminOpen || !adminIds.includes(active)) && !drag && 'max-md:bg-card')}>
            <ShieldCheck className="size-4 shrink-0" />管理员
            <ChevronUp className={cn('ml-auto size-4 shrink-0 transition-transform max-md:ml-1', !adminOpen && 'rotate-180')} />
          </button>
          <div className={cn('grid transition-[grid-template-rows] duration-200', adminOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
            <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden max-md:gap-2">
              {adminItems.map((m) => renderItem(m, true))}
            </div>
          </div>
        </div>
      )}
    </nav>
  )
}

/**
 * 个人中心（对齐 Vue ProfileView）：身份头卡（头像裁剪上传/移除）+
 * 资料/密码双列 + 告警通道 + 服务器管理 + 导入导出 + 管理员入口。
 * 未登录显示登录引导卡。
 */
export default function ProfilePage() {
  const user = useAuthStore((s) => s.user)
  const checked = useAuthStore((s) => s.checked)
  const isLoggedIn = useIsLoggedIn()
  const tourDemo = useTourDemo()
  const demoProfile = tourDemo && !isLoggedIn
  const isAdmin = useIsAdmin()
  const [name, setName] = useState(user?.nickname || '')
  const [bio, setBio] = useState(user?.bio || '')
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [aiOpen, setAiOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  // 首帧用 providers 缓存，避免先闪本地资料/密码菜单再跳账户中心（页面乱跳）
  const [oidcConfigured, setOidcConfigured] = useState(
    () => !!authApi.readProvidersCache()?.oidc?.configured)
  const [emailCodeConfigured, setEmailCodeConfigured] = useState(
    () => authApi.readProvidersCache()?.emailCode?.configured === true)
  const [bindEmailAddr, setBindEmailAddr] = useState('')
  const [bindCode, setBindCode] = useState('')
  const [bindCountdown, setBindCountdown] = useState(0)
  const [emailBusy, setEmailBusy] = useState('')
  const [tab, setTab] = useState(() => {
    const h = window.location.hash.slice(1)
    if (h) return h
    const q = new URLSearchParams(window.location.search)
    return q.has('code') || q.has('error') ? 'account' : 'account'
  })
  const location = useLocation()
  const navigate = useNavigate()
  // 走 router navigate 而非 history.replaceState：后者不通知 router，
  // 页内 Link（如全局告警「管理通知通道」→ #alert-channels）改 hash 时
  // location 与真实 URL 脱节，页签同步失效、点了没反应
  const pick = (t: string) => { setTab(t); navigate(`/profile#${t}`, { replace: true }) }
  // 引导演示横幅开关（未登录演示版式时置位）
  useEffect(() => {
    if (demoProfile) useTourStore.getState().setDemoActive(true)
    else if (!tourDemo) useTourStore.getState().setDemoActive(false)
  }, [demoProfile, tourDemo])

  useEffect(() => {
    // providers 拉取失败（瞬时）保持缓存值，不翻回本地菜单造成乱跳
    void authApi.fetchProviders().then((p) => { if (p) { setOidcConfigured(!!p.oidc?.configured); setEmailCodeConfigured(p.emailCode?.configured === true) } })
    void useAuthStore.getState().refresh().then(() => {
      const u = useAuthStore.getState().user
      setName(u?.nickname || '')
      setBio(u?.bio || '')
    })
  }, [])

  async function saveProfile() {
    setBusy(true)
    try {
      useAuthStore.getState().setUser(
        await authApi.updateProfile({ nickname: name.trim(), bio: bio.trim() }))
      toast('资料已保存')
    } catch (e) { toast(e instanceof Error ? e.message : '保存失败', 'error') }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (bindCountdown <= 0) return
    const t = window.setTimeout(() => setBindCountdown((v) => v - 1), 1000)
    return () => window.clearTimeout(t)
  }, [bindCountdown])
  async function sendBindCode() {
    const email = bindEmailAddr.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('请输入正确的邮箱', 'error'); return }
    setEmailBusy('send')
    try {
      await authApi.sendEmailCode(email)
      setBindCountdown(60)
      toast('验证码已发送到新邮箱')
    } catch (e) { toast(e instanceof Error ? e.message : '验证码发送失败', 'error') }
    finally { setEmailBusy('') }
  }
  async function confirmBindEmail() {
    const email = bindEmailAddr.trim().toLowerCase()
    setEmailBusy('bind')
    try {
      const hadEmail = !!user?.email
      useAuthStore.getState().setUser(await authApi.bindEmail(email, bindCode.trim()))
      setBindEmailAddr(''); setBindCode(''); setBindCountdown(0)
      toast(hadEmail ? '邮箱已更换' : '邮箱已绑定')
    } catch (e) { toast(e instanceof Error ? e.message : '绑定失败', 'error') }
    finally { setEmailBusy('') }
  }
  async function savePassword() {
    if (newPassword.length < 8) { toast('新密码至少 8 位', 'error'); return }
    if (newPassword !== confirmPassword) { toast('两次输入的新密码不一致', 'error'); return }
    setBusy(true)
    try {
      await authApi.changePassword(oldPassword, newPassword, confirmPassword)
      setOldPassword(''); setNewPassword(''); setConfirmPassword('')
      const u = useAuthStore.getState().user
      if (u) useAuthStore.getState().setUser({ ...u, hasPassword: true })
      toast(user?.hasPassword === false ? '密码已设置' : '密码已修改')
    } catch (e) { toast(e instanceof Error ? e.message : '修改失败', 'error') }
    finally { setBusy(false) }
  }
  function onPickAvatar(file: File | undefined) {
    if (file) setCropFile(file)
  }
  async function onCropConfirm(blob: Blob) {
    setAvatarBusy(true)
    try {
      const { avatarUrl } = await authApi.uploadAvatar(blob)
      const u = useAuthStore.getState().user
      if (u) useAuthStore.getState().setUser({ ...u, avatarUrl })
      setCropFile(null)
      toast('头像已更新')
    } catch (e) { toast(e instanceof Error ? e.message : '头像上传失败', 'error') }
    finally { setAvatarBusy(false) }
  }
  async function removeAvatar() {
    setAvatarBusy(true)
    try {
      const { avatarUrl } = await authApi.deleteAvatar()
      const u = useAuthStore.getState().user
      if (u) useAuthStore.getState().setUser({ ...u, avatarUrl })
      toast('头像已移除')
    } catch (e) { toast(e instanceof Error ? e.message : '移除失败', 'error') }
    finally { setAvatarBusy(false) }
  }

  const avatarInput = (
    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
      onChange={(e) => {
        onPickAvatar(e.target.files?.[0])
        e.target.value = '' // 允许重复选同一文件
      }} />
  )

  const menu = [
    ...(oidcConfigured
      ? [{ id: 'account', label: '账号资料', icon: UserRound }]
      : [
          { id: 'profile', label: '资料', icon: UserRound },
          { id: 'password', label: user?.hasPassword === false ? '设置密码' : '修改密码', icon: KeyRound },
          { id: 'passkey', label: 'Passkey', icon: Fingerprint },
        ]),
    { id: 'servers', label: '我的服务器', icon: Server },
    { id: 'alert-channels', label: '告警通道', icon: Bell },
    { id: 'global-alerts', label: '全局告警', icon: Globe },
    { id: 'retention', label: '监控数据保留', icon: Database },
    { id: 'backup', label: '导入 / 导出', icon: ArrowUpDown },
    { id: 'api-tokens', label: 'AI 接入', icon: Bot },
  ]
  const adminMenu = [
    { id: 'admin-site', label: '站点设置', icon: Settings },
    { id: 'admin-login', label: '登录配置', icon: LogIn },
    { id: 'admin-mail', label: '邮件配置', icon: Mail },
    { id: 'admin-users', label: '用户管理', icon: Users },
    { id: 'admin-audit', label: '操作审计', icon: ScrollText },
  ]
  const [adminOpen, setAdminOpen] = useState(() => window.location.hash.startsWith('#admin'))
  const allIds = [...menu.map((m) => m.id), ...(isAdmin ? adminMenu.map((m) => m.id) : [])]
  const active = allIds.includes(tab) ? tab : menu[0].id

  // 页内/跨页 Link 改 hash（如 #alert-channels、#servers）时同步页签；
  // tab 初值只在挂载时读一次 hash，已在个人中心时点链接不会重挂载
  useEffect(() => {
    const h = location.hash.slice(1)
    if (!h) return
    setTab(h)
    if (h.startsWith('admin')) setAdminOpen(true)
  }, [location.hash])

  return (
    <main className="page flex max-w-[1220px] flex-col gap-2.5 text-[13.5px]">
      <header className="pb-1">
        <h1 className="text-[26px] font-bold tracking-[-0.01em]">个人中心</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          {isLoggedIn && user ? `${user.nickname || ''}${user.email ? ` · ${user.email}` : ''}` : '账号、服务器、告警与数据'}
        </p>
      </header>
      {!isLoggedIn && !checked ? (
        // 登录态还没校准完先转圈，不闪「登录后进入个人中心」卡
        <div className="nav-card-surface flex items-center justify-center gap-2 px-6 py-10 text-muted-foreground">
          <Spinner />加载中…
        </div>
      ) : demoProfile ? (
        <div className="flex items-start gap-2.5 max-md:flex-col">
          <aside data-tour="profile" className="nav-card-surface w-[230px] shrink-0 self-start p-2 max-md:w-full max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none">
            <ProfileMenu items={menu} active={active} onPick={pick} />
          </aside>
          <Panel title={menu.find((m) => m.id === active)?.label ?? '个人中心'}>
            {active === 'servers' ? (
              <div className="flex flex-col gap-2">
                {demoServers.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2.5">
                    <span className="size-2 rounded-full bg-ok" />
                    <b>{s.name}</b>
                    <span className="text-muted-foreground">{s.host} · Agent 反连</span>
                    <span className="ml-auto text-[12.5px] text-muted-foreground">监控 / Docker / 终端</span>
                  </div>
                ))}
                <p className="text-[12.5px] text-muted-foreground">登录后在这里添加自己的服务器，一键安装 Agent 即可接入监控与 Docker。</p>
              </div>
            ) : active === 'alert-channels' || active === 'global-alerts' ? (
              <div className="flex flex-col gap-2">
                {[['邮件', 'you@example.com'], ['Bark', '手机推送'], ['Telegram', 'Bot 通知']].map(([n, d]) => (
                  <div key={n} className="flex items-center gap-2 rounded-md border border-border px-3 py-2.5">
                    <b>{n}</b><span className="text-muted-foreground">{d}</span>
                    <span className="ml-auto text-[12.5px] text-ok">已启用</span>
                  </div>
                ))}
                <p className="text-[12.5px] text-muted-foreground">服务器离线、容器异常、证书临期都会推到这里。</p>
              </div>
            ) : active === 'backup' ? (
              <p className="text-muted-foreground">导出全部书签、提示词、Skill、知识库与待办为备份文件，也可导入浏览器书签 HTML。</p>
            ) : active === 'api-tokens' ? (
              <p className="text-muted-foreground">生成 API 令牌让 AI 帮你整理内容，粘贴导入与快照恢复都在 AI 接入里。</p>
            ) : (
              <p className="text-muted-foreground">登录后在这里管理账号资料、Passkey 与社交账号绑定。</p>
            )}
          </Panel>
        </div>
      ) : !isLoggedIn ? (
        <div className="nav-card-surface flex flex-col items-center gap-2.5 px-6 py-10 text-center">
          <SiteLogo className="size-[52px] object-contain" />
          <p className="text-[17px] font-bold">登录后进入个人中心</p>
          <p className="text-muted-foreground">管理头像、资料、服务器与告警通道，数据按账号隔离。</p>
          <Button className="mt-1.5 min-h-11 px-[26px]" onClick={() => openLogin('/profile')}>登录 / 注册</Button>
        </div>
      ) : (
        <div className="flex items-start gap-2.5 max-md:flex-col">
          {/* 左菜单 */}
          <aside data-tour="profile" className="nav-card-surface sticky top-[72px] max-h-[calc(100dvh-88px)] max-md:top-0 w-[230px] shrink-0 self-start overflow-y-auto p-2 max-md:static max-md:max-h-none max-md:w-full max-md:overflow-visible max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none">
            <ProfileMenu items={menu} active={active} onPick={pick}
              adminItems={isAdmin ? adminMenu : undefined}
              adminOpen={adminOpen} onAdminToggle={() => setAdminOpen((v) => !v)} />
          </aside>

          {/* 右内容 */}
          {active === 'account' && oidcConfigured && <Panel title="账号资料"><AccountCenter /></Panel>}
          {active === 'profile' && !oidcConfigured && (
            <Panel title="资料"><div className="flex flex-col gap-2">
              <div className="flex items-center gap-3 pb-1">
                <Avatar className="size-[52px] border border-border">
                  {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" className="object-cover" />}
                  <AvatarFallback className="bg-primary text-[17px] font-bold text-primary-foreground">
                    {(user?.nickname || 'U').slice(0, 1).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <Label aria-label="更换头像" className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-[13px] font-normal hover:bg-surface-2">
                  更换头像{avatarInput}
                </Label>
                {user?.avatarUrl && (
                  <Button variant="ghost" size="sm" disabled={avatarBusy} onClick={removeAvatar}>
                    {avatarBusy && <Spinner />}移除头像
                  </Button>
                )}
              </div>
              <Field label="昵称"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="简介"><Textarea rows={2} value={bio} placeholder="一句话介绍自己" className={cn(textareaClass, 'px-3.5 py-2.5')} onChange={(e) => setBio(e.target.value)} /></Field>
              <div className="flex pt-1"><Button disabled={busy} onClick={saveProfile} className="max-sm:min-h-11 max-sm:w-full">{busy && <Spinner />}保存资料</Button></div>
              <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
                <div className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-[13px] text-muted-foreground">邮箱</span>
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{user?.email || '未绑定'}</span>
                </div>
                {emailCodeConfigured ? (<>
                  <Field label={user?.email ? '新邮箱' : '绑定邮箱'}>
                    <div className="flex gap-2">
                      <Input value={bindEmailAddr} onChange={(e) => setBindEmailAddr(e.target.value)}
                        placeholder="new@example.com" inputMode="email" autoComplete="email" className="min-w-0 flex-1" />
                      <Button variant="outline" disabled={emailBusy !== '' || bindCountdown > 0 || !bindEmailAddr.trim()}
                        onClick={sendBindCode} className="shrink-0 max-sm:min-h-11">
                        {emailBusy === 'send' ? <Spinner /> : bindCountdown > 0 ? `${bindCountdown}s` : '发送验证码'}
                      </Button>
                    </div>
                  </Field>
                  <Field label="验证码">
                    <div className="flex gap-2">
                      <Input value={bindCode} onChange={(e) => setBindCode(e.target.value)}
                        placeholder="6 位验证码" inputMode="numeric" autoComplete="one-time-code" className="min-w-0 flex-1" />
                      <Button disabled={emailBusy !== '' || !bindEmailAddr.trim() || !bindCode.trim()}
                        onClick={confirmBindEmail} className="shrink-0 max-sm:min-h-11">
                        {emailBusy === 'bind' && <Spinner />}{user?.email ? '确认换绑' : '确认绑定'}
                      </Button>
                    </div>
                  </Field>
                </>) : (
                  <p className="text-[12.5px] text-muted-foreground">站点未配置邮件发送，管理员在后台配置 SMTP / Resend 后可{user?.email ? '换绑' : '绑定'}邮箱。</p>
                )}
              </div>
            </div></Panel>
          )}
          {active === 'password' && !oidcConfigured && (
            <Panel title={user?.hasPassword === false ? '设置密码' : '修改密码'}><div className="flex flex-col gap-2">
              {user?.hasPassword === false
                ? <p className="text-[12.5px] text-muted-foreground">当前账号还没有密码（Passkey / 验证码建号），设置后可用邮箱 + 密码登录。</p>
                : <Field label="当前密码"><Input type="password" autoComplete="current-password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} /></Field>}
              <Field label="新密码（至少 8 位）"><Input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></Field>
              <Field label="确认新密码"><Input type="password" autoComplete="new-password" placeholder="再输入一次" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void savePassword() }} /></Field>
              <div className="flex pt-1"><Button variant="outline" disabled={busy} onClick={savePassword} className="max-sm:min-h-11 max-sm:w-full">{busy && <Spinner />}{user?.hasPassword === false ? '确认设置' : '确认修改'}</Button></div>
            </div></Panel>
          )}
          {active === 'passkey' && !oidcConfigured && <Panel title="Passkey"><PasskeyManager /></Panel>}
          {active === 'alert-channels' && (
            <Panel title="告警通道"><div className="flex flex-col gap-2.5">
              <span className="text-[12.5px] text-muted-foreground">Bark / Telegram / Webhook / 邮件，统一在这里维护</span>
              <ChannelManager />
            </div></Panel>
          )}
          {active === 'global-alerts' && (
            <Panel title="全局告警"><AlertPanel scope="server" /><AlertPanel scope="service" /></Panel>
          )}
          {active === 'retention' && <Panel title="监控数据保留"><RetentionPanel embedded /></Panel>}
          {active === 'servers' && <Panel title="我的服务器"><ServerManager embedded /></Panel>}
          {active === 'backup' && <Panel title="导入 / 导出"><BackupPanel embedded /></Panel>}
          {active === 'api-tokens' && (
            <Panel title="AI 接入"><div className="flex flex-col items-start gap-2.5">
              <p className="text-muted-foreground">让 AI 帮你整理书签、待办和文档。</p>
              <Button variant="outline" className="ai-accent-btn" onClick={() => setAiOpen(true)}><Bot />打开 AI 接入</Button>
            </div></Panel>
          )}
          {active === 'admin-site' && isAdmin && <SiteSettings />}
          {active === 'admin-login' && isAdmin && <AuthSettingsPanel section="login" />}
          {active === 'admin-mail' && isAdmin && <AuthSettingsPanel section="mail" />}
          {active === 'admin-users' && isAdmin && <AdminUsersPanel />}
          {active === 'admin-audit' && isAdmin && <AdminAuditPanel />}
        </div>
      )}
      {cropFile && <AvatarCropModal file={cropFile} busy={avatarBusy} onClose={() => setCropFile(null)} onConfirm={onCropConfirm} />}
      <AiAccessDialog open={aiOpen} onClose={() => setAiOpen(false)} />
    </main>
  )
}
