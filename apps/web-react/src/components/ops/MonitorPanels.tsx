'use client'
// base: shadcn/ui + animate-ui motion（Input/Select/Checkbox/Button/Badge 原语）
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { intlLocale } from '@/utils/datetime'
import { Link } from 'react-router'
import { motion } from 'motion/react'
import { nezhaApi, type AlertBinding, type ServiceMonitor } from '@/api/nezha'
import { opsApi, type RetentionUsage } from '@/api/ops'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { CopyButton } from '@/components/common/CopyButton'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { AppSelect, Field, FieldRow } from '@/components/common/form'
import { AlertBell, OpsDialog, Spinner } from './shared'
import AlertBindingModal from './AlertBindingModal'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { ArrowRight, ArrowDown, Trash2 } from 'lucide-react'

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString(intlLocale(), { hour12: false })

/* 服务信号灯：组件与分级逻辑定义在模块顶层，避免每次渲染新组件类型导致子树重挂 */
const grade = (status: string | null, ms: number | null) =>
  status === 'down' || status === 'error' ? 'bad'
    : status !== 'up' && status !== 'ok' ? 'unknown'
      : ms != null && ms > 500 ? 'warn' : 'ok'
const gradeCls = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', unknown: 'bg-unknown' } as const
const gradeText = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', unknown: 'text-muted-foreground' } as const
const iconOf = (s: ServiceMonitor) => {
  if (s.iconUrl) return s.iconUrl
  const host = s.target.replace(/^https?:\/\//, '').split(/[/:]/)[0]
  return host ? `https://${host}/favicon.ico` : ''
}
function Signal({ s }: { s: ServiceMonitor }) {
  const t = useT()
  const gradeLabel = { ok: t('ok'), warn: t('slow'), bad: t('down'), unknown: t('unchecked') } as const
  const g = grade(s.lastStatus, s.lastLatencyMs)
  const recent = (s.recentChecks || []).slice(-30)
  const dots = [...Array(Math.max(0, 30 - recent.length)).fill(null), ...recent]
  const upPct = recent.length
    ? Math.round(recent.filter((c) => c.status === 'up' || c.status === 'ok').length / recent.length * 100) : null
  return (
    <span className="flex min-w-0 flex-col gap-1.5" data-service-signal={g}>
      <span className="flex items-center gap-1.5">
        <i aria-hidden className={cn('size-2.5 shrink-0 rounded-full', gradeCls[g],
          g !== 'unknown' && 'shadow-[0_0_0_4px_color-mix(in_srgb,currentColor_18%,transparent)]', gradeText[g])} />
        <b className={cn('text-[13.5px] whitespace-nowrap', gradeText[g])}>{gradeLabel[g]}</b>
        {s.lastLatencyMs != null && (
          <b className={cn('text-[13.5px] whitespace-nowrap tabular-nums', gradeText[g])}>{s.lastLatencyMs}ms</b>)}
        {upPct != null && <span className="text-[12.5px] whitespace-nowrap text-faint">{upPct}%</span>}
      </span>
      <span className="flex items-center gap-[3px] overflow-visible py-1" aria-label="最近检查信号灯" data-signal-dots={recent.length}>
        {dots.map((c, i) => c == null
          ? <i key={i} aria-hidden className="size-[6px] shrink-0 rounded-full bg-border" />
          : <Hint key={i} label={`${new Date(c.ts).toLocaleTimeString(intlLocale(), { hour12: false })} ${c.status === 'up' ? '正常' : '不可用'}${c.latencyMs != null ? ` ${c.latencyMs}ms` : ''}`}>
              <motion.i aria-hidden whileHover={{ scale: 1.9 }} transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                className={cn('size-[6px] shrink-0 cursor-default rounded-full', gradeCls[grade(c.status, c.latencyMs)],
                  grade(c.status, c.latencyMs) === 'bad' && 'opacity-60')} />
            </Hint>)}
      </span>
    </span>
  )
}

/** 服务监控：卡片网格 + 添加/编辑（icon 可配置，空=自动 favicon） */
export function ServicePanel() {
  const t = useT()
  const [services, setServices] = useState<ServiceMonitor[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const emptyForm = { name: '', iconUrl: '', type: 'http', target: '', port: '', intervalSec: 60, isPublic: false, groupName: '', sortOrder: 0 }
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [bindings, setBindings] = useState<Record<string, AlertBinding>>({})
  const [bellTarget, setBellTarget] = useState<ServiceMonitor | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [embedOpen, setEmbedOpen] = useState(false)
  const [statusSlug, setStatusSlug] = useState('')

  const loadBindings = useCallback(async () => {
    try {
      const list = await nezhaApi.bindings.list()
      setBindings(Object.fromEntries(
        list.filter((b) => b.targetType === 'service' && b.enabled).map((b) => [b.targetKey, b])))
    } catch { /* 铃铛状态失败不打扰 */ }
  }, [])
  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    void loadBindings()
    try { setServices(await nezhaApi.services.list()) }
    catch (e) { setLoadError(errMsg(e, '服务监控加载失败')) }
    finally { setLoading(false) }
  }, [loadBindings])
  useEffect(() => { void load() }, [load])
  // 实时数据：5 秒静默轮询自动更新，不闪加载、不打扰编辑中的表单
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) return
      void nezhaApi.services.list()
        .then((list) => setServices(list))
        .catch(() => undefined)
      void loadBindings()
    }, 5000)
    return () => window.clearInterval(id)
  }, [loadBindings])

  function startEdit(s: ServiceMonitor) {
    setEditingId(s.id)
    setForm({
      name: s.name, iconUrl: s.iconUrl || '', type: s.type, target: s.target,
      port: s.port ? String(s.port) : '', intervalSec: s.intervalSec || 60, isPublic: !!s.isPublic, groupName: s.groupName || '', sortOrder: s.sortOrder ?? 0,
    })
    setFormOpen(true)
  }
  function cancelEdit() { setEditingId(null); setForm(emptyForm); setFormOpen(false) }
  function startAdd() { setEditingId(null); setForm(emptyForm); setFormOpen(true) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { toast(t('svcNeedName'), 'error'); return }
    if (!form.target.trim()) { toast(t('svcNeedTarget'), 'error'); return }
    if (!form.intervalSec || form.intervalSec < 10) { toast(t('svcNeedInterval'), 'error'); return }
    setSaving(true)
    const body = {
      name: form.name.trim(), iconUrl: form.iconUrl.trim() || null, type: form.type,
      target: form.target.trim(), port: form.port ? Number(form.port) : null,
      intervalSec: form.intervalSec, isPublic: form.isPublic,
      groupName: form.groupName.trim() || null, sortOrder: form.sortOrder || 0,
    }
    try {
      if (editingId) {
        const updated = await nezhaApi.services.update(editingId, body)
        setServices((list) => list.map((x) => (x.id === editingId ? { ...x, ...updated } : x)))
        toast(t('svcUpdated'))
      } else {
        await nezhaApi.services.create(body)
        toast(t('svcAdded'))
        await load()
      }
      cancelEdit()
    } catch (err) { toast(errMsg(err), 'error') } finally { setSaving(false) }
  }
  async function check(s: ServiceMonitor) {
    setBusyId(s.id)
    try {
      const updated = await nezhaApi.services.check(s.id)
      setServices((list) => list.map((x) => (x.id === s.id ? { ...x, ...updated } : x)))
      toast(t('svcCheckDone'))
    } catch (err) { toast(errMsg(err), 'error') } finally { setBusyId(null) }
  }
  async function remove(s: ServiceMonitor) {
    setBusyId(s.id)
    try {
      await nezhaApi.services.remove(s.id)
      setServices((list) => list.filter((x) => x.id !== s.id))
      if (editingId === s.id) cancelEdit()
      toast(t('svcDeleted'))
    } catch (err) { toast(errMsg(err), 'error') } finally { setBusyId(null) }
  }

  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-center justify-end gap-2">
        <Button size="sm" variant="outline" onClick={() => { setEmbedOpen(true); void nezhaApi.statusSlug().then(setStatusSlug).catch(() => undefined) }}>博客嵌入代码</Button>
        <Button size="sm" onClick={startAdd} data-service-add>＋ {t('svcAdd')}</Button>
      </div>
      {embedOpen && (() => {
        const origin = window.location.origin
        const snippet = statusSlug ? `<a href="${origin}/status/${statusSlug}" target="_blank" rel="noopener"><img src="${origin}/api/status/${statusSlug}/badge-img" alt="服务状态" style="vertical-align:middle"></a>` : '加载中…'
        return (
          <OpsDialog title="博客嵌入代码" wide={false} onClose={() => setEmbedOpen(false)}
            footer={(
              <>
                <span className="flex-1" />
                <Button type="button" variant="outline" onClick={() => setEmbedOpen(false)}>关闭</Button>
                <CopyButton text={snippet} label="复制代码" fallbackTitle="复制博客嵌入代码" />
              </>
            )}>
            <p className="text-[13px] leading-[1.65] text-muted-foreground">
              把这段贴到博客页脚：有公开服务时显示「全部服务正常 / 部分服务异常」，点进状态页看详情。
              只统计你自己开启了「公开到状态页」的服务（个人专属链接，用户隔离）。
            </p>
            <Textarea readOnly value={snippet} rows={12} aria-label="博客嵌入代码"
              className="font-mono text-[12px] leading-[1.6]"
              onFocus={(e) => e.target.select()} />
          </OpsDialog>
        )
      })()}
      {formOpen && (
        <OpsDialog title={editingId ? `${t('svcEdit')} · ${form.name}` : t('svcAdd')} wide={false}
          onClose={cancelEdit}
          footer={(
            <>
              <span className="flex-1" />
              <Button type="button" variant="outline" disabled={saving} onClick={cancelEdit}>{t('svcCancel')}</Button>
              <Button type="submit" form="service-form" disabled={saving}>
                {saving && <Spinner />}{saving ? (editingId ? t('svcSaving') : t('svcAdding')) : (editingId ? t('svcSave') : t('svcAdd'))}
              </Button>
            </>
          )}>
          {/* 与全站编辑弹窗统一 Field/FieldRow：标签左对齐 muted、双列行窄屏单列。
              原手写 Label flex-col 继承 shadcn Label 的 items-center，标签文字被居中 */}
          <form noValidate id="service-form" onSubmit={submit} className="flex flex-col gap-3.5">
            <FieldRow>
              <Field label={`${t('svcName')} *`}>
                <Input value={form.name} placeholder={t('svcName')} aria-label={t('svcName')} autoFocus
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label={t('checkType')}>
                <AppSelect value={form.type} ariaLabel={t('checkType')}
                  onChange={(v) => setForm({ ...form, type: v })}
                  options={[
                    { value: 'http', label: 'HTTP' }, { value: 'tcp', label: 'TCP' },
                    { value: 'ping', label: 'Ping' }, { value: 'ssl', label: t('sslCert') },
                  ]} />
              </Field>
            </FieldRow>
            <Field label={`${t('svcTarget')} *`}>
              <Input value={form.target} placeholder={t('svcTarget')} aria-label={t('svcTarget')}
                onChange={(e) => setForm({ ...form, target: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label={t('svcPort')}>
                <Input value={form.port} placeholder={t('svcPort')} inputMode="numeric" aria-label={t('svcPort')}
                  onChange={(e) => setForm({ ...form, port: e.target.value })} />
              </Field>
              <Field label={t('intervalSec')}>
                <Input type="number" min={10} aria-label={t('intervalSec')} value={form.intervalSec}
                  onChange={(e) => setForm({ ...form, intervalSec: Number(e.target.value) })}
                  className="text-center" />
              </Field>
            </FieldRow>
            <Label className="font-normal flex cursor-pointer items-center gap-2 text-[13.5px]">
              <Switch checked={form.isPublic} aria-label="公开到状态页"
                onCheckedChange={(v) => setForm({ ...form, isPublic: v })} />
              公开到我的状态页（免登录个人链接可见，不显示目标地址）
            </Label>
            <FieldRow>
              <Field label="分组">
                <Input value={form.groupName} placeholder="如 个人网站（状态页分组）" aria-label="分组"
                  onChange={(e) => setForm({ ...form, groupName: e.target.value })} />
              </Field>
              <Field label="排序">
                <Input type="number" min={0} aria-label="排序" value={form.sortOrder}
                  onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
                  className="text-center" />
              </Field>
            </FieldRow>
            <Field label="Icon URL">
              <Input value={form.iconUrl} placeholder="Icon URL" aria-label="Icon URL"
                onChange={(e) => setForm({ ...form, iconUrl: e.target.value })} />
            </Field>
          </form>
        </OpsDialog>
      )}
      {loading
        ? <p className="text-[13.5px] text-muted-foreground">{t('svcLoading')}</p>
        : loadError
          ? <p className="text-[13.5px] text-bad">{loadError}{' '}
              <Button variant="link" size="sm" className="h-auto px-1" onClick={load}>{t('svcRetry')}</Button>
            </p>
          : <>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {services.map((s) => (
                <article key={s.id} data-service-card={s.id}
                  className={cn('nav-card-surface flex min-w-0 flex-col gap-2 px-3.5 py-3 text-[13.5px]',
                    editingId === s.id && 'border-foreground')}>
                  <div className="flex min-w-0 items-center gap-2.5">
                    {iconOf(s)
                      ? <img src={iconOf(s)} alt="" className="size-9 shrink-0 rounded-[9px] object-contain"
                          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
                      : <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-surface-2 font-bold">{s.name.slice(0, 1)}</span>}
                    <div className="min-w-0 flex-1">
                      <b className="block truncate">{s.name}</b>
                      <Hint label={`${s.type.toUpperCase()} ${s.target}${s.port ? ':' + s.port : ''}`}>
                        <span className="block truncate text-[12.5px] text-muted-foreground">
                          {s.type.toUpperCase()} {s.target}{s.port ? ':' + s.port : ''}
                        </span>
                      </Hint>
                    </div>
                    {!!s.isPublic && <Badge variant="secondary" className="shrink-0 rounded-md">已公开</Badge>}
                    <AlertBell bound={!!bindings[String(s.id)]} label={`告警设置 ${s.name}`}
                      onClick={() => setBellTarget(s)} />
                  </div>
                  <Signal s={s} />
                  {(s.lastMessage || s.sslExpiresAt) && (() => {
                    // https（含 http 跳 https）证书剩余天数：后端 sslDaysLeft 优先，旧数据按到期日现算
                    const days = s.type === 'ssl' ? null
                      : s.sslDaysLeft ?? (s.sslExpiresAt
                        ? Math.floor((new Date(s.sslExpiresAt).getTime() - Date.now()) / 86400000) : null)
                    const sslCls = days == null ? '' : days <= 7 ? 'text-bad' : days <= 30 ? 'text-warn' : 'text-muted-foreground'
                    return (
                      <p className="flex min-w-0 items-center gap-2 text-[12.5px] text-muted-foreground">
                        <Hint label={s.lastMessage || undefined}>
                          <span className="min-w-0 truncate">{s.lastMessage || ''}</span>
                        </Hint>
                        {days != null && (
                          <Hint label={s.sslExpiresAt ? `SSL 证书到期 ${fmtDateTime(s.sslExpiresAt)}` : undefined}>
                            <span className={cn('ml-auto shrink-0 whitespace-nowrap tabular-nums', sslCls)}>
                              {days >= 0 ? `SSL 证书剩余 ${days} 天` : `SSL 证书已过期 ${-days} 天`}
                            </span>
                          </Hint>
                        )}
                      </p>
                    )
                  })()}
                  <div className="mt-auto flex items-center gap-1.5 pt-1">
                    <Button size="sm" variant="outline" className="flex-1" disabled={busyId === s.id}
                      onClick={() => void check(s)}>
                      {busyId === s.id && <Spinner />}{busyId === s.id ? t('svcChecking') : t('svcCheckNow')}
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => startEdit(s)}>
                      {t('svcEdit')}
                    </Button>
                    <Button size="sm" variant="destructive" className="flex-1" disabled={busyId === s.id}
                      onClick={() => void remove(s)}>
                      {t('svcDelete')}
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            {!services.length &&
              <p className="text-[13.5px] text-muted-foreground">{t('svcEmpty')}</p>}
          </>}
      {bellTarget && (
        <AlertBindingModal targetType="service" targetKey={String(bellTarget.id)}
          targetName={bellTarget.name} onClose={() => setBellTarget(null)}
          onSaved={(b) => setBindings((prev) => {
            const next = { ...prev }
            if (b) next[String(bellTarget.id)] = b
            else delete next[String(bellTarget.id)]
            return next
          })} />
      )}
    </section>
  )
}

/**
 * 全局告警阈值（服务器/服务各一份，scope 区分，只提交本区字段）。
 * 通道维护在个人中心；每项点铃铛可单独选通道/规则。（对齐 Vue AlertPanel）
 */
export function AlertPanel({ scope }: { scope: 'server' | 'service' }) {
  const isServer = scope === 'server'
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [cfg, setCfg] = useState({
    cpuThreshold: 90, memThreshold: 90, diskThreshold: 90,
    offlineAlert: true, serviceDownAlert: true, sslExpiryDays: 7,
    serverGlobalEnabled: true, serviceGlobalEnabled: true,
  })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    function withTimeout<T>(p: Promise<T>, ms = 20000): Promise<T> {
      return Promise.race([
        p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('请求超时，请重试')), ms)),
      ])
    }
    try { const remote = await withTimeout(nezhaApi.alertConfig()); setCfg((c) => ({ ...c, ...remote })) }
    catch {
      try { const remote = await withTimeout(nezhaApi.alertConfig()); setCfg((c) => ({ ...c, ...remote })) }
      catch (e) { setLoadError(errMsg(e, '告警配置加载失败')) }
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const patch = isServer
        ? { cpuThreshold: cfg.cpuThreshold, memThreshold: cfg.memThreshold, diskThreshold: cfg.diskThreshold, offlineAlert: cfg.offlineAlert, serverGlobalEnabled: cfg.serverGlobalEnabled }
        : { serviceDownAlert: cfg.serviceDownAlert, sslExpiryDays: cfg.sslExpiryDays, serviceGlobalEnabled: cfg.serviceGlobalEnabled }
      const remote = await nezhaApi.saveAlertConfig(patch); setCfg((c) => ({ ...c, ...remote }))
      toast(isServer ? '服务器全局告警阈值已保存' : '服务全局告警设置已保存')
    } catch (err) { toast(errMsg(err), 'error') } finally { setSaving(false) }
  }

  const num = (label: string, key: 'cpuThreshold' | 'memThreshold' | 'diskThreshold' | 'sslExpiryDays',
    prefix: string, suffix: string, min: number, max: number) => (
    <Label className="font-normal inline-flex items-center gap-1.5 text-[13.5px] text-muted-foreground">
      {prefix}
      <Input type="number" min={min} max={max} aria-label={label} value={cfg[key]}
        onChange={(e) => setCfg({ ...cfg, [key]: Number(e.target.value) })}
        className="h-10 w-[78px] flex-none text-center" />
      {suffix}
    </Label>
  )

  return (
    <section className={isServer ? 'min-w-0' : 'mt-4 min-w-0 border-t border-border pt-4'}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="flex-1 text-[15px] font-semibold">{isServer ? '服务器告警（全局）' : '服务告警（全局）'}</h2>
        <Label className="font-normal flex cursor-pointer items-center gap-2 text-[13.5px]">
          <Switch checked={isServer ? cfg.serverGlobalEnabled : cfg.serviceGlobalEnabled}
            aria-label={isServer ? '服务器全局告警开关' : '服务全局告警开关'}
            onCheckedChange={(v) => setCfg({ ...cfg, ...(isServer ? { serverGlobalEnabled: v } : { serviceGlobalEnabled: v }) })} />
          {(isServer ? cfg.serverGlobalEnabled : cfg.serviceGlobalEnabled) ? '已开启' : '已关闭'}
        </Label>
        <Link to="/profile#alert-channels" onClick={() => window.scrollTo({ top: 0 })} className="inline-flex min-h-9 items-center px-0.5 text-[13.5px] text-primary">
          管理通知通道 →
        </Link>
      </div>
      <p className="mt-1.5 mb-3 text-[12.5px] leading-[1.65] text-muted-foreground">
        这里是全局默认：没单独绑定的{isServer ? '服务器' : '服务'}按下面阈值触发，
        发到接收范围包含{isServer ? '服务器' : '服务'}的通道。
        每一项点铃铛图标可单独选通道和规则。关闭全局只停这里的默认告警，
        不影响已分别设置（点铃铛绑定）的项，它们仍按自己的规则告警。改开关后点保存生效。
      </p>
      {loading
        ? <p className="text-[13.5px] text-muted-foreground">加载中…</p>
        : loadError
          ? <p className="text-[13.5px] text-bad">{loadError}{' '}
              <Button variant="link" size="sm" className="h-auto px-1" onClick={load}>重试</Button>
            </p>
          : (
            <form noValidate onSubmit={save} className="flex flex-row flex-wrap items-center gap-x-3.5 gap-y-2">
              {isServer ? <>
                {num('CPU 阈值', 'cpuThreshold', 'CPU ≥', '%', 1, 100)}
                {num('内存阈值', 'memThreshold', '内存 ≥', '%', 1, 100)}
                {num('磁盘阈值', 'diskThreshold', '磁盘 ≥', '%', 1, 100)}
                <Label className="font-normal flex cursor-pointer items-center gap-2 text-[13.5px]">
                  <Checkbox checked={cfg.offlineAlert} aria-label="离线告警"
                    onCheckedChange={(v) => setCfg({ ...cfg, offlineAlert: v === true })} />
                  离线告警
                </Label>
              </> : <>
                <Label className="font-normal flex cursor-pointer items-center gap-2 text-[13.5px]">
                  <Checkbox checked={cfg.serviceDownAlert} aria-label="服务不可用告警"
                    onCheckedChange={(v) => setCfg({ ...cfg, serviceDownAlert: v === true })} />
                  服务不可用告警
                </Label>
                {num('SSL 提前天数', 'sslExpiryDays', 'SSL 到期提前', '天提醒（0 = 关闭）', 0, 365)}
              </>}
              <Button type="submit" disabled={saving} className="max-sm:min-h-11 max-sm:w-full">
                {saving && <Spinner />}{saving ? '保存中…' : isServer ? '保存全局阈值' : '保存全局设置'}
              </Button>
            </form>
          )}
    </section>
  )
}

/**
 * 数据保留区（监控页）：原始 → 5 分钟聚合 → 1 小时聚合，超期自动清理。
 * 占用为估算（行数 × 平均行长），只统计本人服务器。（对齐 Vue RetentionPanel）
 */
export function RetentionPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const [cfg, setCfg] = useState({ rawDays: 7, m5Days: 30, h1Days: 365 })
  const [limits, setLimits] = useState<Record<string, [number, number]>>({
    rawDays: [1, 90], m5Days: [7, 365], h1Days: [30, 1825],
  })
  const [usage, setUsage] = useState<RetentionUsage | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)

  const fmtBytes = (b: number) =>
    b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB`
      : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB`
        : b >= 1024 ? `${(b / 1024).toFixed(1)} KB` : `${b} B`

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try {
      const [c, u] = await Promise.all([opsApi.retention(), opsApi.retentionUsage()])
      setCfg({ rawDays: c.rawDays, m5Days: c.m5Days, h1Days: c.h1Days })
      setLimits(c.limits)
      setUsage(u)
    } catch (e) { setLoadError(errMsg(e, '保留策略加载失败')) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function save(e: FormEvent) {
    e.preventDefault()
    for (const [key, label] of [['rawDays', '原始指标'], ['m5Days', '5 分钟聚合'], ['h1Days', '1 小时聚合']] as const) {
      const [min, max] = limits[key]
      const v = cfg[key]
      if (!Number.isInteger(v) || v < min || v > max) {
        toast(`${label}保留期必须是 ${min}~${max} 的整数（天）`, 'error')
        return
      }
    }
    setSaving(true)
    try {
      const saved = await opsApi.saveRetention({ ...cfg })
      setCfg({ rawDays: saved.rawDays, m5Days: saved.m5Days, h1Days: saved.h1Days })
      setUsage(await opsApi.retentionUsage().catch(() => usage))
      toast('数据保留策略已保存，超期数据会在下一轮清理时聚合后删除')
    } catch (err) { toast(errMsg(err), 'error') } finally { setSaving(false) }
  }

  /* 三档时间轴：越久越粗。圆点密度示意数据精细度 */
  const stages = [
    {
      key: 'rawDays' as const, usageKey: 'raw', when: '最近', title: '精细数据',
      range: `最近 ${cfg.rawDays} 天`, desc: '每个采样点都留着，看曲线最细。', dots: 24,
    },
    {
      key: 'm5Days' as const, usageKey: 'm5', when: '之后', title: '5 分钟一个点',
      range: `${cfg.rawDays} 天前 ~ ${cfg.m5Days} 天前`, desc: '自动压缩成 5 分钟平均值，省空间。', dots: 10,
    },
    {
      key: 'h1Days' as const, usageKey: 'h1', when: '更久', title: '1 小时一个点',
      range: `${cfg.m5Days} 天前 ~ ${cfg.h1Days} 天前`, desc: '再压缩成 1 小时平均值，只看长期趋势。', dots: 4,
    },
  ]
  const stageCard = (s: (typeof stages)[number]) => {
    const u = usage?.tables.find((t) => t.key === s.usageKey)
    return (
      <div key={s.key} className="min-w-0 flex-1 rounded-md border border-border bg-surface/60 p-3.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-muted-foreground">{s.when}</span>
          <span className="flex items-center gap-[3px]" aria-hidden>
            {Array.from({ length: s.dots }).map((_, i) => (
              <span key={i} className="size-[5px] rounded-full bg-foreground/70" />
            ))}
          </span>
        </div>
        <div className="text-[15px] font-semibold">{s.title}</div>
        <div className="mt-0.5 text-[12.5px] font-medium text-muted-foreground">{s.range}</div>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">{s.desc}</p>
        <Label className="mt-3 flex items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
          保留到
          <Input type="number" min={limits[s.key][0]} max={limits[s.key][1]} aria-label={`${s.title}保留天数`}
            value={cfg[s.key]} onChange={(e) => setCfg({ ...cfg, [s.key]: Number(e.target.value) })}
            className="h-[36px] w-[72px] flex-none text-center" />
          天前
        </Label>
        {u && (
          <div className="mt-2.5 border-t border-border pt-2 text-[12.5px] text-muted-foreground">
            现在占 <b className="text-foreground">{fmtBytes(u.bytesEst)}</b>
            <span className="ml-1.5">（{u.rows.toLocaleString()} 行）</span>
          </div>
        )}
      </div>
    )
  }
  const arrow = (
    <div className="flex flex-none flex-col items-center justify-center gap-0.5 px-0.5 text-muted-foreground max-sm:py-1" aria-hidden>
      <ArrowRight className="size-4 max-sm:hidden" />
      <ArrowDown className="size-4 sm:hidden" />
      <span className="whitespace-nowrap text-[11px] max-sm:hidden">到期压缩</span>
    </div>
  )

  return (
    <section className="min-w-0">
      {!embedded && <h2 className="mb-1 text-[15px] font-semibold">监控数据保留</h2>}
      <p className="mb-3 text-[13.5px] leading-relaxed text-muted-foreground">
        数据越久存得越粗：最近的看得细，久远的只留趋势，这样能存很久又不占地方。
      </p>
      {loading
        ? <p className="text-[13.5px] text-muted-foreground">加载中…</p>
        : loadError
          ? <p className="text-[13.5px] text-bad">{loadError}{' '}
              <Button variant="link" size="sm" className="h-auto px-1" onClick={load}>重试</Button>
            </p>
          : <form noValidate onSubmit={save}>
            <div className="flex items-stretch max-sm:flex-col">
              {stageCard(stages[0])}{arrow}{stageCard(stages[1])}{arrow}{stageCard(stages[2])}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <Trash2 className="size-3.5" aria-hidden />
                超过 {cfg.h1Days} 天的数据自动删除（每 10 分钟清理一轮）
              </span>
              {usage && (
                <span className="text-[12.5px] text-muted-foreground">
                  你的 {usage.serverCount} 台服务器合计约{' '}
                  <b className="text-foreground">{fmtBytes(usage.totalBytesEst)}</b>（估算）
                </span>
              )}
              <Button type="submit" disabled={saving} className="ml-auto max-sm:ml-0">
                {saving && <Spinner />}{saving ? '保存中…' : '保存'}
              </Button>
            </div>
          </form>}
    </section>
  )
}
