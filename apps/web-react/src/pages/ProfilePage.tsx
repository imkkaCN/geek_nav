'use client'
// base: shadcn/ui + animate-ui motion（Button/Input/Textarea/Badge 原语）
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { UserRound, KeyRound, Bot, Fingerprint, Bell, Globe, Database, Server, ArrowUpDown, ShieldCheck, Settings, Users, ScrollText, LogIn, Mail } from 'lucide-react'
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
import BubbleMenu, { type BubbleMenuItem } from '@/components/common/BubbleMenu'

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

  const menu: BubbleMenuItem[] = [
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
  const adminMenu: BubbleMenuItem[] = [
    { id: 'admin-site', label: '站点设置', icon: Settings },
    { id: 'admin-login', label: '登录配置', icon: LogIn },
    { id: 'admin-mail', label: '邮件配置', icon: Mail },
    { id: 'admin-users', label: '用户管理', icon: Users },
    { id: 'admin-audit', label: '操作审计', icon: ScrollText },
  ]
  const [adminOpen, setAdminOpen] = useState(() => window.location.hash.startsWith('#admin'))
  const allIds = [...menu.map((m) => m.id), ...(isAdmin ? adminMenu.map((m) => m.id) : [])]
  const active = allIds.includes(tab) ? tab : menu[0].id
  // 管理员子项扁平进同一菜单：收起时不渲染（无多余边框/占位），
  // 展开时紧跟「管理员」开关后，桌面缩进、手机横条分隔线+小一号显层级
  const menuItems: BubbleMenuItem[] = [
    ...menu,
    ...(isAdmin ? [
      { id: '__admin', label: '管理员', icon: ShieldCheck, toggle: true, expanded: adminOpen },
      ...(adminOpen ? adminMenu.map((m, i) => ({ ...m, indent: true, groupStart: i === 0 })) : []),
    ] : []),
  ]
  const pickMenu = (id: string) => {
    if (id === '__admin') setAdminOpen((v) => !v)
    else pick(id)
  }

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
      {/* 页头不用 <header>：全站 header 玻璃规则是给顶栏的，会给页头套边框底色 */}
      <div className="pb-1">
        <h1 className="text-[26px] font-bold tracking-[-0.01em]">个人中心</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          {isLoggedIn && user ? `${user.nickname || ''}${user.email ? ` · ${user.email}` : ''}` : '账号、服务器、告警与数据'}
        </p>
      </div>
      {!isLoggedIn && !checked ? (
        // 登录态还没校准完先转圈，不闪「登录后进入个人中心」卡
        <div className="nav-card-surface flex items-center justify-center gap-2 px-6 py-10 text-muted-foreground">
          <Spinner />加载中…
        </div>
      ) : demoProfile ? (
        <div className="flex items-start gap-2.5 max-md:flex-col">
          <aside data-tour="profile" className="nav-card-surface w-[230px] shrink-0 self-start p-2 max-md:w-full max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none">
            <BubbleMenu items={menu} active={active} onPick={pick} ariaLabel="个人中心菜单" pillId="profile" />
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
          <aside data-tour="profile" className="nav-card-surface sticky top-[72px] max-h-[calc(100dvh-88px)] max-md:top-0 w-[230px] shrink-0 self-start overflow-y-auto p-2 max-md:static max-md:max-h-none max-md:w-full max-md:min-w-0 max-md:overflow-visible max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none">
            <BubbleMenu items={menuItems} active={active} onPick={pickMenu}
              ariaLabel="个人中心菜单" pillId="profile" fallbackId="__admin" />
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
