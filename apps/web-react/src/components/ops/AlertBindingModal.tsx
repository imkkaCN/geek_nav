'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Checkbox/Input/Button/Badge 原语）
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  nezhaApi, type AlertBinding, type AlertTargetType, type NotifyChannel,
} from '@/api/nezha'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { OpsDialog, Spinner } from './shared'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'

/**
 * 单项告警设置弹窗（铃铛）：为这一项单独选通道 + 规则。
 * 未绑定 = 走全局阈值 + 通道接收范围；保存绑定后只发所选通道；
 * 「恢复全局」删除绑定。通道本身在个人中心维护。（对齐 Vue AlertBindingModal）
 */
export default function AlertBindingModal({ targetType, targetKey, targetName, onClose, onSaved }: {
  targetType: AlertTargetType; targetKey: string; targetName: string
  onClose: () => void; onSaved: (b: AlertBinding | null) => void
}) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [emailConfigured, setEmailConfigured] = useState(true)
  const [existing, setExisting] = useState<AlertBinding | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [rules, setRules] = useState({
    cpuThreshold: 90, memThreshold: 90, diskThreshold: 90, offlineAlert: true,
    serviceDownAlert: true, sslExpiryDays: 7,
    containerStoppedAlert: true, containerUnhealthyAlert: true,
  })
  const kindLabel = targetType === 'server' ? '服务器' : targetType === 'service' ? '服务监控' : '容器'
  const typeLabel = (t: string) =>
    ({ bark: 'Bark', telegram: 'Telegram', webhook: 'Webhook', email: '邮件' } as Record<string, string>)[t] ?? t

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try {
      const [ch, bindings, cfg] = await Promise.all([
        nezhaApi.channels.listWithMeta(), nezhaApi.bindings.list(), nezhaApi.alertConfig(),
      ])
      setChannels(ch.channels); setEmailConfigured(ch.emailConfigured)
      const b = bindings.find(
        (x) => x.targetType === targetType && x.targetKey === targetKey && x.enabled) ?? null
      setExisting(b)
      setSelected(b ? [...b.channelIds] : [])
      setRules({
        cpuThreshold: b?.cpuThreshold ?? cfg.cpuThreshold,
        memThreshold: b?.memThreshold ?? cfg.memThreshold,
        diskThreshold: b?.diskThreshold ?? cfg.diskThreshold,
        offlineAlert: b?.offlineAlert ?? cfg.offlineAlert,
        serviceDownAlert: b?.serviceDownAlert ?? cfg.serviceDownAlert,
        sslExpiryDays: b?.sslExpiryDays ?? cfg.sslExpiryDays,
        containerStoppedAlert: b?.containerStoppedAlert ?? true,
        containerUnhealthyAlert: b?.containerUnhealthyAlert ?? true,
      })
    } catch (e) { setLoadError(errMsg(e, '告警设置加载失败')) } finally { setLoading(false) }
  }, [targetType, targetKey])
  useEffect(() => { void load() }, [load])

  const toggleChannel = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function save() {
    if (!selected.length) { toast('至少选一个通知通道（或点「恢复全局」不单独绑定）', 'error'); return }
    setSaving(true)
    try {
      const base = { targetType, targetKey, targetName, channelIds: selected, enabled: true }
      const payload = targetType === 'server'
        ? { ...base, cpuThreshold: rules.cpuThreshold, memThreshold: rules.memThreshold, diskThreshold: rules.diskThreshold, offlineAlert: rules.offlineAlert }
        : targetType === 'service'
          ? { ...base, serviceDownAlert: rules.serviceDownAlert, sslExpiryDays: rules.sslExpiryDays }
          : { ...base, containerStoppedAlert: rules.containerStoppedAlert, containerUnhealthyAlert: rules.containerUnhealthyAlert }
      const saved = await nezhaApi.bindings.upsert(payload)
      toast(`「${targetName}」告警已单独设置`)
      onSaved(saved)
      onClose()
    } catch (e) { toast(errMsg(e), 'error') } finally { setSaving(false) }
  }
  async function restoreGlobal() {
    if (!existing) { onClose(); return }
    setRemoving(true)
    try {
      await nezhaApi.bindings.remove(existing.id)
      toast(`「${targetName}」已恢复全局告警配置`)
      onSaved(null)
      onClose()
    } catch (e) { toast(errMsg(e), 'error') } finally { setRemoving(false) }
  }

  const numField = (label: string, key: 'cpuThreshold' | 'memThreshold' | 'diskThreshold' | 'sslExpiryDays',
    prefix: string, suffix: string, min: number, max: number) => (
    <Label className="font-normal inline-flex min-h-11 flex-wrap items-center gap-2 text-[13.5px] text-muted-foreground">
      {prefix}
      <Input type="number" min={min} max={max} aria-label={label} value={rules[key]}
        onChange={(e) => setRules((r) => ({ ...r, [key]: Number(e.target.value) }))}
        className="h-10 w-[82px] text-center" />
      {suffix}
    </Label>
  )
  const checkField = (label: string, key: 'offlineAlert' | 'serviceDownAlert' | 'containerStoppedAlert' | 'containerUnhealthyAlert') => (
    <Label className="font-normal flex min-h-11 cursor-pointer items-center gap-2.5 text-[13.5px]">
      <Checkbox checked={rules[key]} aria-label={label}
        onCheckedChange={(v) => setRules((r) => ({ ...r, [key]: v === true }))} />
      {label}
    </Label>
  )

  return (
    <OpsDialog title={`告警设置 · ${targetName}`} onClose={onClose} wide={false}
      footer={<>
        {existing && (
          <Button variant="outline" disabled={removing || saving} onClick={restoreGlobal} className="mr-auto">
            {removing && <Spinner />}{removing ? '恢复中…' : '恢复全局'}
          </Button>
        )}
        <Button variant="outline" disabled={saving} onClick={onClose}>取消</Button>
        <Button disabled={saving || loading || !!loadError} onClick={save}>
          {saving && <Spinner />}{saving ? '保存中…' : '保存绑定'}
        </Button>
      </>}>
      {loading ? <p className="text-[13.5px] text-muted-foreground">加载中…</p>
        : loadError ? (
          <p className="text-[13.5px] text-bad">{loadError}{' '}
            <Button variant="link" size="sm" className="h-auto px-1" onClick={load}>重试</Button>
          </p>
        ) : (
          <div>
            <p className="mb-3 text-[13.5px] leading-relaxed text-muted-foreground">
              {existing
                ? `这台${kindLabel}已单独绑定：只发下面选中的通道，规则以这里为准。`
                : targetType === 'docker'
                  ? '容器告警需要单独绑定才会触发：选好通道和规则保存即可。'
                  : `当前走全局配置（监控页底部阈值 + 通道接收范围）。保存后这台${kindLabel}改为单独通道/规则。`}
            </p>
            <h3 className="mb-2 text-[13.5px] font-semibold">通知通道</h3>
            {channels.length ? (
              <div className="flex flex-col gap-1.5">
                {channels.map((c) => (
                  <Label key={c.id} className={cn(
                    'font-normal flex min-h-11 cursor-pointer flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2',
                    selected.includes(c.id) && 'border-foreground/60 bg-surface-2')}>
                    <Checkbox checked={selected.includes(c.id)} aria-label={`通道 ${c.name}`}
                      onCheckedChange={() => toggleChannel(c.id)} />
                    <b className="max-w-[44%] truncate text-[13.5px]">{c.name}</b>
                    <Badge variant="outline">{typeLabel(c.type)}</Badge>
                    {!c.enabled && <Badge variant="outline" className="border-warn/45 text-warn">已停用</Badge>}
                    {c.type === 'email' && !emailConfigured &&
                      <Badge variant="outline" className="border-warn/45 text-warn">邮件未配置</Badge>}
                    <Hint label={c.url}>
                      <span className="min-w-0 flex-1 basis-[120px] truncate text-[12.5px] text-muted-foreground">{c.url}</span>
                    </Hint>
                  </Label>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-muted-foreground">
                还没有通知通道，先去{' '}
                <Link to="/profile#alert-channels" onClick={onClose} className="text-primary">个人中心添加通道</Link>
                （Bark / Telegram / Webhook / 邮件）。
              </p>
            )}
            {channels.length > 0 && (
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
                通道增删改在<Link to="/profile#alert-channels" onClick={onClose} className="text-primary">个人中心 · 告警通道</Link>。
              </p>
            )}
            <h3 className="mt-3.5 mb-2 text-[13.5px] font-semibold">告警规则</h3>
            <div className="flex flex-col gap-1">
              {targetType === 'server' && <>
                {numField('CPU 阈值', 'cpuThreshold', 'CPU ≥', '%', 1, 100)}
                {numField('内存阈值', 'memThreshold', '内存 ≥', '%', 1, 100)}
                {numField('磁盘阈值', 'diskThreshold', '磁盘 ≥', '%', 1, 100)}
                {checkField('离线告警（5 分钟无上报）', 'offlineAlert')}
              </>}
              {targetType === 'service' && <>
                {checkField('服务不可用（down）告警', 'serviceDownAlert')}
                {numField('SSL 提前天数', 'sslExpiryDays', 'SSL 证书提前', '天提醒（0 = 关闭）', 0, 365)}
              </>}
              {targetType === 'docker' && <>
                {checkField('容器停止告警（删除/改名也按停止报）', 'containerStoppedAlert')}
                {checkField('容器不健康（unhealthy）告警', 'containerUnhealthyAlert')}
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
                  后台约每分钟查一次容器状态；服务器连不上时不误报。同一告警 30 分钟内只发一次。
                </p>
              </>}
            </div>
          </div>
        )}
    </OpsDialog>
  )
}
