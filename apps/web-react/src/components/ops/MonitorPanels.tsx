'use client'
// base: shadcn/ui + animate-ui motion（Input/Select/Checkbox/Button/Badge 原语）
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { nezhaApi, type AlertBinding, type ServiceMonitor } from '@/api/nezha'
import { opsApi, type RetentionUsage } from '@/api/ops'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { AlertBell, OpsDialog, Spinner } from './shared'
import AlertBindingModal from './AlertBindingModal'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', { hour12: false })

/** 服务监控：卡片网格 + 添加/编辑（icon 可配置，空=自动 favicon） */
export function ServicePanel() {
  const t = useT()
  const [services, setServices] = useState<ServiceMonitor[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const emptyForm = { name: '', iconUrl: '', type: 'http', target: '', port: '', intervalSec: 60 }
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [bindings, setBindings] = useState<Record<string, AlertBinding>>({})
  const [bellTarget, setBellTarget] = useState<ServiceMonitor | null>(null)
  const [formOpen, setFormOpen] = useState(false)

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
      port: s.port ? String(s.port) : '', intervalSec: s.intervalSec || 60,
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
      intervalSec: form.intervalSec,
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
  const grade = (status: string | null, ms: number | null) =>
    status === 'down' || status === 'error' ? 'bad'
      : status !== 'up' && status !== 'ok' ? 'unknown'
        : ms != null && ms > 500 ? 'warn' : 'ok'
  const gradeCls = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', unknown: 'bg-unknown' } as const
  const gradeText = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', unknown: 'text-muted-foreground' } as const
  const gradeLabel = { ok: t('ok'), warn: t('slow'), bad: t('down'), unknown: t('unchecked') } as const
  const iconOf = (s: ServiceMonitor) => {
    if (s.iconUrl) return s.iconUrl
    const host = s.target.replace(/^https?:\/\//, '').split(/[/:]/)[0]
    return host ? `https://${host}/favicon.ico` : ''
  }
  const Signal = ({ s }: { s: ServiceMonitor }) => {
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
        <span className="flex gap-[3px] overflow-hidden" aria-label="最近检查信号灯" data-signal-dots={recent.length}>
          {dots.map((c, i) => c == null
            ? <i key={i} aria-hidden className="size-[6px] shrink-0 rounded-full bg-border" />
            : <Hint key={i} label={`${new Date(c.ts).toLocaleTimeString('zh-CN', { hour12: false })} ${c.status === 'up' ? '正常' : '不可用'}${c.latencyMs != null ? ` ${c.latencyMs}ms` : ''}`}>
                <i aria-hidden
                  className={cn('size-[6px] shrink-0 rounded-full', gradeCls[grade(c.status, c.latencyMs)],
                    grade(c.status, c.latencyMs) === 'bad' && 'opacity-60')} />
              </Hint>)}
        </span>
      </span>
    )
  }

  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-center justify-end">
        <Button size="sm" onClick={startAdd} data-service-add>＋ {t('svcAdd')}</Button>
      </div>
      {formOpen && (
        <OpsDialog title={editingId ? `${t('svcEdit')} · ${form.name}` : t('svcAdd')} wide={false}
          onClose={cancelEdit}>
          <form noValidate id="service-form" onSubmit={submit} className="flex flex-col gap-3">
            <Label className="font-normal flex flex-col gap-1 text-[13.5px]">{t('svcName')}
              <Input value={form.name} placeholder={t('svcName')} aria-label={t('svcName')} autoFocus
                onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-[38px] text-[13.5px]" />
            </Label>
            <Label className="font-normal flex flex-col gap-1 text-[13.5px]">{t('checkType')}
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger aria-label={t('checkType')} className="h-[38px] w-full text-[13.5px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="http">HTTP</SelectItem><SelectItem value="tcp">TCP</SelectItem>
                  <SelectItem value="ping">Ping</SelectItem><SelectItem value="ssl">{t('sslCert')}</SelectItem>
                </SelectContent>
              </Select>
            </Label>
            <Label className="font-normal flex flex-col gap-1 text-[13.5px]">{t('svcTarget')}
              <Input value={form.target} placeholder={t('svcTarget')} aria-label={t('svcTarget')}
                onChange={(e) => setForm({ ...form, target: e.target.value })} className="h-[38px] text-[13.5px]" />
            </Label>
            <Label className="font-normal flex flex-col gap-1 text-[13.5px]">Icon URL
              <Input value={form.iconUrl} placeholder="Icon URL" aria-label="Icon URL"
                onChange={(e) => setForm({ ...form, iconUrl: e.target.value })} className="h-[38px] text-[13.5px]" />
            </Label>
            <div className="flex gap-3">
              <Label className="font-normal flex flex-1 flex-col gap-1 text-[13.5px]">{t('svcPort')}
                <Input value={form.port} placeholder={t('svcPort')} inputMode="numeric" aria-label={t('svcPort')}
                  onChange={(e) => setForm({ ...form, port: e.target.value })} className="h-[38px] text-[13.5px]" />
              </Label>
              <Label className="font-normal flex flex-1 flex-col gap-1 text-[13.5px]">{t('intervalSec')}
                <Input type="number" min={10} aria-label={t('intervalSec')} value={form.intervalSec}
                  onChange={(e) => setForm({ ...form, intervalSec: Number(e.target.value) })}
                  className="h-[38px] text-center text-[13.5px]" />
              </Label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={cancelEdit}>{t('svcCancel')}</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner />}{saving ? (editingId ? t('svcSaving') : t('svcAdding')) : (editingId ? t('svcSave') : t('svcAdd'))}
              </Button>
            </div>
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
                    <AlertBell bound={!!bindings[String(s.id)]} label={`告警设置 ${s.name}`}
                      onClick={() => setBellTarget(s)} />
                  </div>
                  <Signal s={s} />
                  {(s.lastMessage || s.sslExpiresAt) && (
                    <Hint label={s.lastMessage || undefined}>
                      <p className="truncate text-[12.5px] text-muted-foreground">
                        {s.lastMessage || ''}{s.sslExpiresAt ? ` · ${fmtDateTime(s.sslExpiresAt)}` : ''}
                      </p>
                    </Hint>
                  )}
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
    <section className="nav-card-surface mt-4 min-w-0 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="flex-1 text-[15px] font-semibold">{isServer ? '服务器告警（全局）' : '服务告警（全局）'}</h2>
        <Label className="font-normal flex cursor-pointer items-center gap-2 text-[13.5px]">
          <Switch checked={isServer ? cfg.serverGlobalEnabled : cfg.serviceGlobalEnabled}
            aria-label={isServer ? '服务器全局告警开关' : '服务全局告警开关'}
            onCheckedChange={(v) => setCfg({ ...cfg, ...(isServer ? { serverGlobalEnabled: v } : { serviceGlobalEnabled: v }) })} />
          {(isServer ? cfg.serverGlobalEnabled : cfg.serviceGlobalEnabled) ? '已开启' : '已关闭'}
        </Label>
        <Link to="/profile#alert-channels" className="inline-flex min-h-9 items-center px-0.5 text-[13.5px] text-primary">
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

  const field = (label: string, key: 'rawDays' | 'm5Days' | 'h1Days') => (
    <Label className="font-normal inline-flex items-center gap-1.5 text-[13.5px] whitespace-nowrap text-muted-foreground">
      {label}
      <Input type="number" min={limits[key][0]} max={limits[key][1]} aria-label={`${label}保留天数`}
        value={cfg[key]} onChange={(e) => setCfg({ ...cfg, [key]: Number(e.target.value) })}
        className="h-[38px] w-[76px] flex-none text-center max-sm:w-[68px]" />
      天
    </Label>
  )

  return (
    <section className="min-w-0">
      {!embedded && <h2 className="mb-1 text-[15px] font-semibold">监控数据保留</h2>}
      <p className="mb-2.5 text-[13.5px] text-muted-foreground">
        监控数据不会永远存：原始指标到期先聚合成 5 分钟、再聚合成 1 小时，超期自动清理（每 10 分钟一轮）。
      </p>
      {loading
        ? <p className="text-[13.5px] text-muted-foreground">加载中…</p>
        : loadError
          ? <p className="text-[13.5px] text-bad">{loadError}{' '}
              <Button variant="link" size="sm" className="h-auto px-1" onClick={load}>重试</Button>
            </p>
          : <>
            <form noValidate onSubmit={save} className="mb-2 flex flex-row flex-wrap items-center gap-x-3.5 gap-y-2">
              {field('原始指标', 'rawDays')}
              {field('5 分钟聚合', 'm5Days')}
              {field('1 小时聚合', 'h1Days')}
              <Button type="submit" disabled={saving}>
                {saving && <Spinner />}{saving ? '保存中…' : '保存保留期'}
              </Button>
            </form>
            {usage && (
              <p className="text-[13.5px] leading-[1.7] text-muted-foreground">
                当前占用（估算，只算你的 {usage.serverCount} 台服务器）：
                {usage.tables.map((t) => (
                  <span key={t.key} className="mr-3 inline-block whitespace-nowrap">
                    {t.label} {t.rows.toLocaleString()} 行 · 约 {fmtBytes(t.bytesEst)}
                  </span>
                ))}
                <b className="whitespace-nowrap text-foreground">合计约 {fmtBytes(usage.totalBytesEst)}</b>
              </p>
            )}
          </>}
    </section>
  )
}
