'use client'
// base: shadcn/ui + animate-ui motion（Button/Badge 原语）
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { RefreshCw, Upload } from 'lucide-react'
import { useAuthStore, useIsAdmin, useIsLoggedIn } from '@/stores/auth'
import { adminApi } from '@/api/admin'
import { opsApi, type AuditLog } from '@/api/ops'
import { ApiError } from '@/api/client'
import type { AuthUser, UserRole } from '@/api/types'
import { errMsg } from '@/utils/permissions'
import { fmtDateTime } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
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
  }, [])
  const field = (key: keyof typeof form, label: string, placeholder: string) => (
    <div className="flex min-w-0 flex-col gap-1.5">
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
      await useSettingsStore.getState().loadSiteMeta()
      toast('站点设置已保存')
    } catch (e) { toast(errMsg(e, '保存失败'), 'error') } finally { setSaving(false) }
  }
  return (
    <section className="nav-card-surface flex min-w-0 flex-1 flex-col gap-3 p-4">
      <h2 className="text-[17px] font-semibold">站点设置</h2>
      <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
        {field('title', '站点标题', '极客导航')}
        {field('heroSubtitle', '问候副标题', '所有服务，一个入口。（留空跟随语言）')}
        {field('footerName', '页脚名称', '极客导航 GeekNav')}
        {uploadField('icon', 'iconUrl', '图标 Icon')}
        {uploadField('favicon', 'faviconUrl', 'Favicon')}
        {field('footerIntro', '页脚介绍', '一句话介绍')}
        {field('footerCopyright', '页脚版权', '© 2026 …（留空自动）')}
        {field('icpBeian', 'ICP 备案号', '京ICP备…号（留空不显示）')}
        {field('policeBeian', '公安备案号', '京公网安备…号（留空不显示）')}
        {field('contactEmail', '联系邮箱', 'support@example.com（留空不显示）')}
        {field('contactUrl', '联系链接', 'https://…（留空不显示）')}
      </div>
      {(form.iconUrl || form.faviconUrl) && (
        <div className="flex items-center gap-3 text-[13.5px] text-muted-foreground">
          {form.iconUrl && <img src={form.iconUrl} alt="" className="size-[42px] object-contain" />}
          {form.faviconUrl && <img src={form.faviconUrl} alt="" className="size-6 object-contain" />}
          <span>预览</span>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-2 pb-2">
          <Switch id="site-hitokotoEnabled" checked={hitokotoOn} onCheckedChange={setHitokotoOn} />
          <Label htmlFor="site-hitokotoEnabled">每日一言</Label>
        </div>
        <div className="min-w-[240px] flex-1">{field('hitokotoApi', '一言 API', '留空用一言 v1.hitokoto.cn')}</div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="site-footerLinks">页脚链接</Label>
        <Textarea id="site-footerLinks" rows={4} value={form.footerLinks}
          placeholder={'每行一条：名称|https://example.com'}
          onChange={(e) => setForm({ ...form, footerLinks: e.target.value })} />
      </div>
      <div>
        <Button disabled={saving} onClick={() => void save()}>{saving ? <Spinner /> : null}保存站点设置</Button>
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
  if (loading) return <section className="nav-card-surface min-w-0 flex-1 p-4 text-[13.5px] text-muted-foreground">加载中…</section>
  return (<>
  <section className="nav-card-surface flex min-w-0 flex-1 flex-col gap-[9px] p-4">
    <h2 className="text-[17px] font-semibold">用户（{users.length}）</h2>
    {users.map((u) => (
      <article key={u.id}
        className="flex min-w-0 flex-wrap items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-[13px]">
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
  <section className="nav-card-surface flex min-w-0 flex-1 flex-col gap-[9px] p-4">
    <h2 className="text-[17px] font-semibold">我的操作审计（最近 {audit.length} 条）</h2>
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

/** 管理员面板（对齐 Vue AdminView）：用户列表/角色/删除 + 自己的 ops 审计 */
export default function AdminPage() {
  const user = useAuthStore((s) => s.user)
  const checked = useAuthStore((s) => s.checked)
  const isLoggedIn = useIsLoggedIn()
  const isAdmin = useIsAdmin()
  const [users, setUsers] = useState<AuthUser[]>([])
  const [audit, setAudit] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmState, setConfirmState] = useState<{
    title: string; body: string; label: string; danger: boolean
    run: () => Promise<void>
  } | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try {
      setUsers(await adminApi.listUsers())
      setAudit((await opsApi.audit(30).catch(() => ({ logs: [] }))).logs)
    } catch (e) {
      setLoadError(e instanceof ApiError && e.status === 403
        ? '只有管理员可以访问此面板。' : errMsg(e, '用户列表加载失败'))
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  function askRole(u: AuthUser, role: UserRole) {
    setConfirmState({
      title: role === 'admin' ? '设为管理员？' : '降为普通用户？',
      body: `「${u.nickname}」（${u.email}）将${role === 'admin' ? '获得管理员权限，可管理公共内容与全部用户' : '失去管理员权限'}。`,
      label: '确认', danger: role !== 'admin',
      run: async () => {
        const { user: updated } = await adminApi.setRole(u.id, role)
        setUsers((list) => list.map((x) => (x.id === u.id ? updated : x)))
        toast('角色已更新')
      },
    })
  }
  function askDelete(u: AuthUser) {
    setConfirmState({
      title: '删除用户？',
      body: `「${u.nickname}」（${u.email}）及其私有导航、内容与服务器配置将被一并删除，此操作不可恢复。`,
      label: '确认删除', danger: true,
      run: async () => {
        await adminApi.removeUser(u.id)
        setUsers((list) => list.filter((x) => x.id !== u.id))
        toast('用户已删除')
      },
    })
  }
  async function runConfirm() {
    if (!confirmState || busy) return
    setBusy(true)
    try { await confirmState.run(); setConfirmState(null) }
    catch (e) { toast(errMsg(e, '操作失败'), 'error'); setConfirmState(null) }
    finally { setBusy(false) }
  }

  return (
    <main className="page flex max-w-[900px] flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3.5">
        <div>
          <h1 className="text-[17px] font-bold tracking-[-0.01em]">管理员面板</h1>
          <p className="mt-0.5 max-w-[640px] text-[13.5px] text-muted-foreground">
            用户与角色管理。服务器等私有资产管理员也无特权，不在此展示。
          </p>
        </div>
        <Button variant="outline" disabled={loading} onClick={load}>
          {loading ? <Spinner /> : <RefreshCw />}刷新
        </Button>
      </div>

      {!isLoggedIn && checked ? (
        <StateBox title="登录后访问">
          <Button asChild className="mt-1.5">
            <Link to="/login?redirect=/admin">去登录</Link>
          </Button>
        </StateBox>
      ) : checked && !isAdmin ? (
        <StateBox title="无管理员权限">
          <p className="text-[13.5px] text-muted-foreground">
            当前账号是普通用户，此面板仅管理员可用。
          </p>
          <Button asChild variant="outline" className="mt-1.5">
            <Link to="/profile">回个人中心</Link>
          </Button>
        </StateBox>
      ) : loading ? (
        <StateBox>
          <p className="text-[13.5px] text-muted-foreground">加载中…</p>
        </StateBox>
      ) : loadError ? (
        <StateBox title="加载失败">
          <p className="text-[13.5px] text-muted-foreground">{loadError}</p>
          <Button className="mt-1.5" onClick={load}>重试</Button>
        </StateBox>
      ) : (
        <>
          <SiteSettings />
          <AdminUsersPanel />
          <AdminAuditPanel />
        </>
      )}

      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title || ''}
        body={confirmState?.body || ''}
        label={confirmState?.label || ''}
        danger={confirmState?.danger}
        busy={busy}
        onClose={() => setConfirmState(null)}
        onConfirm={runConfirm}
      />
    </main>
  )
}
