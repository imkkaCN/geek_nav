'use client'
// base: shadcn/ui + animate-ui motion（Button/Badge 原语）
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { openLogin } from '@/stores/login'
import { RefreshCw, Upload } from 'lucide-react'
import { useAuthStore, useIsAdmin, useIsLoggedIn } from '@/stores/auth'
import { adminApi, authConfigApi, type AuthConfigView } from '@/api/admin'
import { opsApi, type AuditLog } from '@/api/ops'
import type { AuthUser, UserRole } from '@/api/types'
import { errMsg } from '@/utils/permissions'
import { fmtDateTime } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/common/CopyButton'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Hint } from '@/components/common/hint'
import { ConfirmDialog, Spinner, StateBox } from '@/components/ops/shared'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { fetchSiteMeta, updateSiteMeta, uploadSiteIcon } from '@/api/personal'
import { useSettingsStore } from '@/stores/settings'


/** 站点设置：标题/icon/favicon/页脚（管理员可改；页脚底部 GeekNav 署名不可改） */
export function SiteSettings() {
  const [form, setForm] = useState({ title: '', iconUrl: '', faviconUrl: '', footerName: '', footerIntro: '', footerLinks: '', footerCopyright: '', hitokotoApi: '', icpBeian: '', policeBeian: '', heroSubtitle: '', contactEmail: '', contactUrl: '' })
  const [hitokotoOn, setHitokotoOn] = useState(true)
  const [ops, setOps] = useState({ opsWriteEnabled: false, opsTerminalEnabled: false })
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    void fetchSiteMeta().then((m) => {
      setForm({
        title: m.title || '', iconUrl: m.iconUrl || '', faviconUrl: m.faviconUrl || '',
        footerName: m.footerName || '', footerIntro: m.footerIntro || '',
        footerLinks: m.footerLinks || '', footerCopyright: m.footerCopyright || '',
        hitokotoApi: m.hitokotoApi || '', icpBeian: m.icpBeian || '', policeBeian: m.policeBeian || '', heroSubtitle: m.heroSubtitle || '',
        contactEmail: m.contactEmail || '', contactUrl: m.contactUrl || '',
      })
      setHitokotoOn(m.hitokotoEnabled !== '0' && m.hitokotoEnabled !== 'false')
    })
    void authConfigApi.get().then((v) => setOps({ opsWriteEnabled: !!v.enabled.opsWriteEnabled, opsTerminalEnabled: !!v.enabled.opsTerminalEnabled })).catch(() => undefined)
  }, [])
  const field = (key: keyof typeof form, label: string, placeholder: string, wide = false) => (
    <div className={cn('flex min-w-0 flex-col gap-1.5', wide && 'sm:col-span-2')}>
      <Label htmlFor={`site-${key}`}>{label}</Label>
      <Input id={`site-${key}`} value={form[key]} placeholder={placeholder}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  )
  const [uploading, setUploading] = useState<'icon' | 'favicon' | ''>('')
  async function onUpload(kind: 'icon' | 'favicon', file: File | undefined) {
    if (!file) return
    setUploading(kind)
    try {
      const { url } = await uploadSiteIcon(kind, file)
      setForm((f) => ({ ...f, [kind === 'icon' ? 'iconUrl' : 'faviconUrl']: url }))
      await useSettingsStore.getState().loadSiteMeta()
      toast(kind === 'icon' ? '图标已上传' : 'Favicon 已上传')
    } catch (e) { toast(errMsg(e, '上传失败'), 'error') } finally { setUploading('') }
  }
  const uploadField = (kind: 'icon' | 'favicon', key: 'iconUrl' | 'faviconUrl', label: string) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={`site-${key}`}>{label}</Label>
      <div className="flex gap-2">
        <Input id={`site-${key}`} value={form[key]} placeholder="https://…（留空用默认）"
          onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
        <Button type="button" variant="outline" disabled={uploading === kind} className="shrink-0"
          onClick={() => document.getElementById(`site-${kind}-file`)?.click()}>
          {uploading === kind ? <Spinner /> : <Upload />}上传
        </Button>
        <input id={`site-${kind}-file`} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico"
          className="hidden" onChange={(e) => { void onUpload(kind, e.target.files?.[0]); e.target.value = '' }} />
      </div>
    </div>
  )
  async function save() {
    setSaving(true)
    try {
      for (const [k, v] of Object.entries(form)) await updateSiteMeta(k, v.trim())
      await updateSiteMeta('hitokotoEnabled', hitokotoOn ? '1' : '0')
      await authConfigApi.save({ ...ops })
      await useSettingsStore.getState().loadSiteMeta()
      toast('站点设置已保存')
    } catch (e) { toast(errMsg(e, '保存失败'), 'error') } finally { setSaving(false) }
  }
  return (
    <section className="flex w-full min-w-0 flex-col gap-3">
      <div className="nav-card-surface flex flex-col gap-4 p-5 max-md:p-4">
        <h2 className="text-[16px] font-semibold">基本设置</h2>
        <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
          {field('title', '站点标题', 'GeekNav')}
          {field('heroSubtitle', '问候副标题', '所有服务，一个入口。（留空跟随语言）')}
          {uploadField('icon', 'iconUrl', '图标 Icon')}
          {uploadField('favicon', 'faviconUrl', 'Favicon')}
          {(form.iconUrl || form.faviconUrl) && (
            <div className="flex items-center gap-3 text-[13.5px] text-muted-foreground sm:col-span-2">
              {form.iconUrl && <img src={form.iconUrl} alt="" className="size-[42px] object-contain" />}
              {form.faviconUrl && <img src={form.faviconUrl} alt="" className="size-6 object-contain" />}
              <span>预览</span>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="site-hitokotoEnabled">每日一言</Label>
            <div className="flex h-9 items-center">
              <Switch id="site-hitokotoEnabled" checked={hitokotoOn} onCheckedChange={setHitokotoOn} />
            </div>
          </div>
          {field('hitokotoApi', '一言 API', '留空用一言 v1.hitokoto.cn')}
        </div>
      </div>
      <div className="nav-card-surface flex flex-col gap-4 p-5 max-md:p-4">
        <h2 className="text-[16px] font-semibold">页脚与备案</h2>
        <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
          {field('footerName', '页脚名称', 'GeekNav')}
          {field('footerIntro', '页脚介绍', '一句话介绍')}
          {field('footerCopyright', '页脚版权', '© 2026 …（留空自动）')}
          {field('icpBeian', 'ICP 备案号', '京ICP备…号（留空不显示）')}
          {field('policeBeian', '公安备案号', '京公网安备…号（留空不显示）')}
          {field('contactEmail', '联系邮箱', 'support@example.com（留空不显示）')}
          {field('contactUrl', '联系链接', 'https://…（留空不显示）', true)}
          <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="site-footerLinks">页脚链接</Label>
            <Textarea id="site-footerLinks" rows={3} value={form.footerLinks}
              placeholder={'每行一条：名称|https://example.com'}
              onChange={(e) => setForm({ ...form, footerLinks: e.target.value })} />
          </div>
        </div>
      </div>
      <div className="nav-card-surface flex flex-col gap-4 p-5 max-md:p-4">
        <h2 className="text-[16px] font-semibold">运维功能</h2>
        <div className="flex items-center justify-between gap-3">
          <span className="flex flex-col gap-0.5">
            <Label htmlFor="ops-write">Docker 写操作</Label>
            <span className="text-[12.5px] text-muted-foreground">容器启停/重启、Compose 编辑与部署。默认关闭，开启后仍需每台服务器单独授权。</span>
          </span>
          <Switch id="ops-write" checked={ops.opsWriteEnabled} onCheckedChange={(v) => setOps({ ...ops, opsWriteEnabled: v })} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex flex-col gap-0.5">
            <Label htmlFor="ops-terminal">终端</Label>
            <span className="text-[12.5px] text-muted-foreground">容器/宿主终端。默认关闭，需同时开启写操作与每台服务器的终端能力。</span>
          </span>
          <Switch id="ops-terminal" checked={ops.opsTerminalEnabled} onCheckedChange={(v) => setOps({ ...ops, opsTerminalEnabled: v })} />
        </div>
      </div>
      <div className="flex justify-end">
        <Button disabled={saving} onClick={() => void save()} className="min-w-32 max-sm:w-full">{saving ? <Spinner /> : null}保存站点设置</Button>
      </div>
    </section>
  )
}

/** 登录与发信配置：统一账号/Google/GitHub/SMTP/Resend/开放注册。
 *  secret 只回掩码、留空保存不改；env 配了的项锁定只读；回调自动拼只读复制。 */
const AUTH_GROUPS = [
  {
    id: 'oidc', title: '统一账号登录（OIDC）', enabledKey: 'oidcEnabled', configuredKey: 'oidc',
    hint: '接 Logto 等 OIDC 身份服务。配好后登录框置顶「使用{显示名称}登录」，用户点了才跳转。',
    fields: [
      { key: 'oidcDisplayName', label: '显示名称', placeholder: '统一账号（留空默认）' },
      { key: 'oidcClientId', label: 'Client ID', placeholder: '在身份服务应用里查看' },
      { key: 'oidcIssuer', label: 'Issuer 地址', placeholder: 'https://auth.example.com/oidc' },
      { key: 'oidcClientSecret', label: 'Client Secret', placeholder: '留空不改', secret: true },
    ],
    callbackKey: 'oidc', callbackLabel: '回调地址（填到身份服务的 Redirect URIs）',
  },
  {
    id: 'google', title: 'Google 登录', enabledKey: 'googleEnabled', configuredKey: 'google',
    hint: '在 Google Cloud 控制台建 OAuth 客户端后填入。',
    fields: [
      { key: 'googleClientId', label: 'Client ID', placeholder: 'xxxx.apps.googleusercontent.com' },
      { key: 'googleClientSecret', label: 'Client Secret', placeholder: '留空不改', secret: true },
    ],
    callbackKey: 'google', callbackLabel: '回调地址（填到 Google 的已授权重定向 URI）',
  },
  {
    id: 'github', title: 'GitHub 登录', enabledKey: 'githubEnabled', configuredKey: 'github',
    hint: '在 GitHub Settings → Developer settings 建 OAuth App 后填入。',
    fields: [
      { key: 'githubClientId', label: 'Client ID', placeholder: 'Ov23li…' },
      { key: 'githubClientSecret', label: 'Client Secret', placeholder: '留空不改', secret: true },
    ],
    callbackKey: 'github', callbackLabel: '回调地址（填到 GitHub OAuth App 的 Authorization callback URL）',
  },
  {
    id: 'mail', title: '发信（邮箱验证码）', enabledKey: null, configuredKey: 'mail',
    hint: '自建 SMTP 优先，未填 SMTP 时用 Resend。二选一即可，发件人必填。',
    fields: [
      { key: 'smtpHost', label: 'SMTP 主机', placeholder: 'smtp.example.com' },
      { key: 'smtpPort', label: 'SMTP 端口', placeholder: '587（465 为隐式 TLS）' },
      { key: 'smtpUser', label: 'SMTP 用户名', placeholder: '通常是邮箱地址' },
      { key: 'smtpPassword', label: 'SMTP 密码', placeholder: '留空不改', secret: true },
      { key: 'resendApiKey', label: 'Resend API Key', placeholder: 're_…（留空不改）', secret: true },
      { key: 'mailFrom', label: '发件人', placeholder: 'noreply@example.com' },
    ],
    callbackKey: null, callbackLabel: '',
  },
] as const

const AUTH_WIDE_FIELDS = new Set(['oidcIssuer', 'oidcClientSecret'])

/** section=login 只渲染统一账号/Google/GitHub/开放注册；section=mail 只渲染发信。
 *  保存只提交本页字段，不覆盖另一页配置。 */
export function AuthSettingsPanel({ section = 'login' }: { section?: 'login' | 'mail' }) {
  const groups = AUTH_GROUPS.filter((g) => section === 'mail' ? g.id === 'mail' : g.id !== 'mail')
  const me = useAuthStore((s) => s.user)
  const [view, setView] = useState<AuthConfigView | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [enabled, setEnabled] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState('')
  const [testTo, setTestTo] = useState('')
  const load = (v: AuthConfigView) => {
    setView(v)
    const next: Record<string, string> = {}
    for (const g of AUTH_GROUPS) for (const f of g.fields)
      next[f.key] = 'secret' in f && f.secret ? '' : (v.fields[f.key]?.value ?? '')
    setForm(next)
    setEnabled({ ...v.enabled })
  }
  useEffect(() => {
    void authConfigApi.get().then(load).catch((e) => toast(errMsg(e, '登录配置加载失败'), 'error'))
  }, [])
  useEffect(() => { if (me?.email) setTestTo((t) => t || me.email!) }, [me])

  async function save() {
    if (!view) return
    const patch: Record<string, string | boolean | null> = {}
    for (const g of groups) for (const f of g.fields) {
      if (view.fields[f.key]?.locked) continue
      const value = (form[f.key] ?? '').trim()
      if ('secret' in f && f.secret) { if (value) patch[f.key] = value }
      else patch[f.key] = value
    }
    for (const k of section === 'login'
      ? ['oidcEnabled', 'googleEnabled', 'githubEnabled', 'registerEnabled'] : [])
      patch[k] = !!enabled[k]
    setSaving(true)
    try {
      load(await authConfigApi.save(patch))
      toast(section === 'mail' ? '邮件配置已保存' : '登录配置已保存')
    } catch (e) { toast(errMsg(e, '保存失败'), 'error') } finally { setSaving(false) }
  }
  async function clearSecret(key: string, label: string) {
    try {
      load(await authConfigApi.save({ [key]: null }))
      toast(`已清除${label}`)
    } catch (e) { toast(errMsg(e, '清除失败'), 'error') }
  }
  async function testOidc() {
    setTesting('oidc')
    try {
      const r = await authConfigApi.testOidc((form.oidcIssuer ?? '').trim())
      toast(r.pathConvention
        ? 'OIDC discovery 正常，可以保存启用'
        : 'discovery 可达，但端点路径与本站约定（/auth、/token）不一致，请确认 IdP 类型')
    } catch (e) { toast(errMsg(e, 'OIDC 测试失败'), 'error') } finally { setTesting('') }
  }
  async function testMail() {
    setTesting('mail')
    try {
      const values: Record<string, string> = {}
      for (const k of ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPassword', 'resendApiKey', 'mailFrom'])
        if ((form[k] ?? '').trim()) values[k] = form[k].trim()
      const r = await authConfigApi.testMail(testTo.trim(), values)
      toast(`测试邮件已通过 ${r.via === 'smtp' ? 'SMTP' : 'Resend'} 发送到 ${r.to}`)
    } catch (e) { toast(errMsg(e, '测试邮件发送失败'), 'error') } finally { setTesting('') }
  }
  if (!view)
    return <div className="nav-card-surface w-full min-w-0 p-5 text-[13.5px] text-muted-foreground max-md:p-4">{section === 'mail' ? '邮件配置加载中…' : '登录配置加载中…'}</div>
  return (
    <section className="flex w-full min-w-0 flex-col gap-3">
        {groups.map((g) => (
          <div key={g.id} className="nav-card-surface flex flex-col gap-4 p-5 max-md:p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-semibold">
                {g.title}
                <Badge variant="outline" className={view.configured[g.configuredKey] ? 'border-foreground font-semibold' : 'text-muted-foreground'}>
                  {view.configured[g.configuredKey] ? '已配置' : '未配置'}
                </Badge>
              </h2>
              {g.enabledKey && (
                <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  启用
                  <Switch aria-label={`${g.title}启用`} checked={!!enabled[g.enabledKey]}
                    onCheckedChange={(v) => setEnabled({ ...enabled, [g.enabledKey!]: v })} />
                </span>
              )}
            </div>
            <p className="-mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{g.hint}</p>
            <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
            {g.fields.map((f) => {
              const meta = view.fields[f.key]
              const isSecret = 'secret' in f && f.secret
              return (
                <div key={f.key} className={cn('flex min-w-0 flex-col gap-1.5', AUTH_WIDE_FIELDS.has(f.key) && 'sm:col-span-2')}>
                  <Label htmlFor={`auth-${f.key}`} className="flex items-center gap-2">
                    {f.label}
                    {meta?.locked && <Badge variant="outline" className="text-muted-foreground">已由环境变量锁定</Badge>}
                    {isSecret && meta?.set && !meta.locked && (
                      <button type="button" className="text-[12px] font-normal text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        onClick={() => void clearSecret(f.key, f.label)}>清除已存密钥</button>
                    )}
                  </Label>
                  <Input id={`auth-${f.key}`}
                    type={isSecret ? 'password' : 'text'} autoComplete="off"
                    disabled={meta?.locked}
                    value={meta?.locked ? meta.value : (form[f.key] ?? '')}
                    placeholder={isSecret && meta?.set ? `已保存 ${meta.value}，留空不改` : f.placeholder}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                </div>
              )
            })}
            {g.callbackKey && (
              <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor={`auth-callback-${g.id}`}>{g.callbackLabel}</Label>
                <div className="flex gap-2">
                  <Input id={`auth-callback-${g.id}`} readOnly value={view.callbacks[g.callbackKey]} />
                  <CopyButton variant="outline" className="shrink-0" label="复制"
                    text={view.callbacks[g.callbackKey!]} fallbackTitle="复制回调地址" />
                </div>
              </div>
            )}
            {g.id === 'oidc' && (
              <div className="sm:col-span-2">
                <Button type="button" variant="outline" disabled={testing === 'oidc'} onClick={() => void testOidc()}>
                  {testing === 'oidc' ? <Spinner /> : null}测试连接（discovery）
                </Button>
              </div>
            )}
            {g.id === 'mail' && (
              <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="auth-test-to">测试收件邮箱</Label>
                <div className="flex gap-2">
                  <Input id="auth-test-to" type="email" value={testTo} placeholder="you@example.com"
                    onChange={(e) => setTestTo(e.target.value)} />
                  <Button type="button" variant="outline" className="shrink-0" disabled={testing === 'mail'}
                    onClick={() => void testMail()}>
                    {testing === 'mail' ? <Spinner /> : null}发送测试邮件
                  </Button>
                </div>
              </div>
            )}
            </div>
          </div>
        ))}
        {section === 'login' && (
        <div className="nav-card-surface flex flex-col gap-4 p-5 max-md:p-4">
          <h2 className="text-[16px] font-semibold">账号</h2>
          <div className="flex items-center justify-between gap-3">
            <span className="flex flex-col gap-0.5">
              <Label htmlFor="auth-registerEnabled">开放注册</Label>
              <span className="text-[12.5px] text-muted-foreground">
                关闭后隐藏本站注册入口并拒绝新注册；统一账号/Google/GitHub 登录仍可自动建号。
              </span>
            </span>
            <Switch id="auth-registerEnabled" checked={!!enabled.registerEnabled}
              onCheckedChange={(v) => setEnabled({ ...enabled, registerEnabled: v })} />
          </div>
        </div>
        )}
      <div className="flex justify-end">
        <Button disabled={saving} onClick={() => void save()} className="min-w-32 max-sm:w-full">{saving ? <Spinner /> : null}{section === 'mail' ? '保存邮件配置' : '保存登录配置'}</Button>
      </div>
    </section>
  )
}

export function AdminUsersPanel() {
  const user = useAuthStore((s) => s.user)
  const [users, setUsers] = useState<AuthUser[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [confirmState, setConfirmState] = useState<{ title: string; body: string; label: string; danger: boolean; run: () => Promise<void> } | null>(null)
  useEffect(() => { void adminApi.listUsers().then(setUsers).catch((e) => toast(errMsg(e, '用户列表加载失败'), 'error')).finally(() => setLoading(false)) }, [])
  function askRole(u: AuthUser, role: UserRole) {
    setConfirmState({ title: role === 'admin' ? '设为管理员？' : '降为普通用户？', body: `「${u.nickname}」（${u.email}）将${role === 'admin' ? '获得管理员权限，可管理公共内容与全部用户' : '失去管理员权限'}。`, label: '确认', danger: role !== 'admin', run: async () => { const { user: updated } = await adminApi.setRole(u.id, role); setUsers((list) => list.map((x) => (x.id === u.id ? updated : x))); toast('角色已更新') } })
  }
  function askDelete(u: AuthUser) {
    setConfirmState({ title: '删除用户？', body: `「${u.nickname}」（${u.email}）及其私有导航、内容与服务器配置将被一并删除，此操作不可恢复。`, label: '确认删除', danger: true, run: async () => { await adminApi.removeUser(u.id); setUsers((list) => list.filter((x) => x.id !== u.id)); toast('用户已删除') } })
  }
  async function runConfirm() {
    if (!confirmState || busy) return
    setBusy(true)
    try { await confirmState.run(); setConfirmState(null) } catch (e) { toast(errMsg(e, '操作失败'), 'error'); setConfirmState(null) } finally { setBusy(false) }
  }
  if (loading) return <section className="nav-card-surface w-full min-w-0 p-5 text-[13.5px] text-muted-foreground max-md:p-4">加载中…</section>
  return (<>
  <section className="nav-card-surface flex w-full min-w-0 flex-col gap-2.5 p-5 max-md:p-4">
    <h2 className="text-[16px] font-semibold">用户（{users.length}）</h2>
    {users.map((u) => (
      <article key={u.id}
        className="flex min-w-0 flex-wrap items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
        <Avatar className="size-[42px] shrink-0 border border-border">
          {u.avatarUrl && <AvatarImage src={u.avatarUrl} alt="" className="object-cover" />}
          <AvatarFallback className="bg-primary font-bold text-primary-foreground">
            {(u.nickname || 'U').slice(0, 1).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-[180px] flex-1 flex-col gap-0.5">
          <strong className="inline-flex items-center gap-2">
            {u.nickname}
            {u.id === user?.id && (
              <Badge variant="outline" className="border-primary text-primary">
                我
              </Badge>
            )}
          </strong>
          <span className="text-[13.5px] text-muted-foreground">
            {u.email} · 注册于 {fmtDateTime(u.createdAt)}
          </span>
        </div>
        <Badge variant="outline"
          className={cn(u.role === 'admin' &&
            'border-foreground bg-foreground font-semibold text-background')}>
          {u.role === 'admin' ? '管理员' : '普通用户'}
        </Badge>
        <div className="flex flex-wrap gap-[7px]">
          {u.role !== 'admin' ? (
            <Button variant="outline" size="sm" disabled={busy}
              onClick={() => askRole(u, 'admin')}>设为管理员</Button>
          ) : (
            <Hint label={u.id === user?.id ? '不能降级自己' : undefined}>
              <span className="inline-flex">
                <Button variant="outline" size="sm"
                  disabled={busy || u.id === user?.id}
                  onClick={() => askRole(u, 'user')}>降为普通用户</Button>
              </span>
            </Hint>
          )}
          <Hint label={u.id === user?.id ? '不能删除自己' : undefined}>
            <span className="inline-flex">
              <Button variant="destructive" size="sm"
                disabled={busy || u.id === user?.id}
                onClick={() => askDelete(u)}>删除</Button>
            </span>
          </Hint>
        </div>
      </article>
    ))}
  </section>
    <ConfirmDialog open={!!confirmState} title={confirmState?.title || ''} body={confirmState?.body || ''} label={confirmState?.label || ''} danger={confirmState?.danger} busy={busy} onClose={() => setConfirmState(null)} onConfirm={runConfirm} />
  </>)
}

export function AdminAuditPanel() {
  const [audit, setAudit] = useState<AuditLog[]>([])
  useEffect(() => { void opsApi.audit(30).then((r) => setAudit(r.logs)).catch(() => setAudit([])) }, [])
  return (
  <section className="nav-card-surface flex w-full min-w-0 flex-col gap-2.5 p-5 max-md:p-4">
    <h2 className="text-[16px] font-semibold">我的操作审计（最近 {audit.length} 条）</h2>
    {!audit.length && (
      <p className="text-[13.5px] text-muted-foreground">
        暂无写操作/终端审计记录（启停、部署、终端开/关会记录在这里）。
      </p>
    )}
    {audit.map((log) => (
      <div key={log.id}
        className="flex flex-wrap items-center gap-2.5 border-b border-border px-0.5 py-2 text-[13.5px] last:border-b-0">
        <Badge variant="outline"
          className={cn(
            log.result === 'ok' && 'text-ok',
            (log.result === 'disabled' || log.result === 'denied') && 'text-warn',
            log.result === 'error' && 'text-bad',
          )}>
          {log.result}
        </Badge>
        <span className="min-w-[200px] flex-1 [overflow-wrap:anywhere]">
          {log.action} · {log.targetType} {log.targetId}
          {log.detail && <span className="text-muted-foreground"> · {log.detail}</span>}
        </span>
        <span className="text-[13.5px] text-muted-foreground">
          {fmtDateTime(log.createdAt)}
        </span>
      </div>
    ))}
  </section>
  )
}

/** 管理后台：站点设置 / 登录配置 / 邮件配置 / 用户管理 / 操作审计（与个人中心管理员组共用面板） */
export default function AdminPage() {
  const checked = useAuthStore((s) => s.checked)
  const isLoggedIn = useIsLoggedIn()
  const isAdmin = useIsAdmin()
  const [tab, setTab] = useState<'site' | 'login' | 'mail' | 'users' | 'audit'>('site')
  const [refreshKey, setRefreshKey] = useState(0)
  const tabs = [
    { id: 'site', label: '站点设置' },
    { id: 'login', label: '登录配置' },
    { id: 'mail', label: '邮件配置' },
    { id: 'users', label: '用户管理' },
    { id: 'audit', label: '操作审计' },
  ] as const
  return (
    <main className="page flex max-w-[1220px] flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3.5">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.01em]">管理后台</h1>
          <p className="mt-1 text-[13.5px] text-muted-foreground">站点、登录、邮件、用户与操作审计</p>
        </div>
        <Button variant="outline" onClick={() => setRefreshKey((k) => k + 1)}>
          <RefreshCw />刷新
        </Button>
      </div>
      {!isLoggedIn && checked ? (
        <StateBox title="登录后访问">
          <Button className="mt-1.5" onClick={() => openLogin('/admin')}>去登录</Button>
        </StateBox>
      ) : checked && !isAdmin ? (
        <StateBox title="无管理员权限">
          <p className="text-[13.5px] text-muted-foreground">当前账号是普通用户，此面板仅管理员可用。</p>
          <Button asChild variant="outline" className="mt-1.5"><Link to="/profile">回个人中心</Link></Button>
        </StateBox>
      ) : !checked ? (
        <StateBox><p className="text-[13.5px] text-muted-foreground">加载中…</p></StateBox>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="管理后台模块">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={cn('inline-flex min-h-10 items-center rounded-md border px-4 text-[13.5px] transition-colors',
                  tab === t.id ? 'border-foreground bg-foreground font-semibold text-background'
                    : 'border-border text-muted-foreground hover:text-foreground')}>
                {t.label}
              </button>
            ))}
          </div>
          <div key={refreshKey} className="flex min-w-0">
            {tab === 'site' && <SiteSettings />}
            {tab === 'login' && <AuthSettingsPanel section="login" />}
            {tab === 'mail' && <AuthSettingsPanel section="mail" />}
            {tab === 'users' && <AdminUsersPanel />}
            {tab === 'audit' && <AdminAuditPanel />}
          </div>
        </>
      )}
    </main>
  )
}
