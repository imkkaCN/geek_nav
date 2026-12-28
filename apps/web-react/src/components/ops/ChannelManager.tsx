'use client'
// base: shadcn/ui + animate-ui motion（Button/Input/Badge/Switch/Select/Alert 原语）
import { useCallback, useEffect, useState } from 'react'
import {
  nezhaApi, type NotifyChannel, type NotifyChannelType, type NotifyScope,
} from '@/api/nezha'
import { errMsg } from '@/utils/permissions'
import { toast } from '@/components/common/toast'
import { AppSelect, Field } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog, NoticeBanner } from './shared'
import { cn } from '@/lib/utils'

/**
 * 告警通道统一维护（个人中心，对齐 Vue ChannelManager）：增删改 + 测试 +
 * 启用开关 + 全局范围。服务器/服务/容器各自在铃铛弹窗里选通道；
 * 没单独绑定的项按这里的「接收范围」走全局分流。
 * 邮件经 Resend 发，未配置明确标不可用。
 */
const TYPE_OPTIONS = [
  { value: 'bark', label: 'Bark' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'webhook', label: 'Webhook' },
  { value: 'email', label: '邮件' },
]
const SCOPE_OPTIONS = [
  { value: 'both', label: '全部告警' },
  { value: 'server', label: '服务器告警' },
  { value: 'service', label: '服务告警' },
]
const typeLabel = (t: string) => TYPE_OPTIONS.find((x) => x.value === t)?.label ?? t
const scopeOf = (c: NotifyChannel): NotifyScope => c.scope ?? 'both'

/** 每类通道填什么 + 格式示例（切换类型即换提示） */
const HINTS: Record<NotifyChannelType, {
  urlLabel: string; urlPlaceholder: string; hint: string
  secret: boolean; secretLabel?: string; secretPlaceholder?: string
}> = {
  bark: {
    urlLabel: 'Bark 推送基址', urlPlaceholder: 'https://api.day.app/AbCdEfGh123456',
    hint: '打开 iPhone 的 Bark App，复制推送地址，去掉最后的「/标题/内容」部分，只留基址。自建 Bark 服务器填自己的域名，如 https://bark.example.com/你的Key。',
    secret: false,
  },
  telegram: {
    urlLabel: 'Chat ID', urlPlaceholder: '-1001234567890 或 @频道名',
    hint: '填接收消息的 chat_id：个人/群组是数字 ID（如 -1001234567890），公开频道填 @频道名。先在 Telegram 里给你的 bot 发一条消息，bot 才能给你发。',
    secret: true, secretLabel: 'Bot Token', secretPlaceholder: '123456789:ABCdefGHIjklMNOpqrsTUVwxyz',
  },
  webhook: {
    urlLabel: 'Webhook 地址', urlPlaceholder: 'https://example.com/hook',
    hint: '告警时向该地址 POST JSON：{"title":"标题","content":"内容","message":"内容","source":"geeknav","ts":"时间"}。密钥可选，填了请求会带 Authorization: Bearer <密钥>。',
    secret: true, secretLabel: 'Bearer 密钥（可选）', secretPlaceholder: '留空则不带 Authorization 头',
  },
  email: {
    urlLabel: '收件邮箱', urlPlaceholder: 'you@example.com',
    hint: '告警邮件发到这个邮箱，主题为「[GeekNav] 告警标题」。发信走服务端 Resend 配置。',
    secret: false,
  },
}

interface ChannelForm {
  name: string; type: NotifyChannelType; url: string; secret: string; scope: NotifyScope
}

export default function ChannelManager() {
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [emailConfigured, setEmailConfigured] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [testResult, setTestResult] = useState<Record<number, { ok: boolean; message: string }>>({})
  const [removing, setRemoving] = useState<NotifyChannel | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState<ChannelForm>({
    name: '', type: 'bark', url: '', secret: '', scope: 'both',
  })
  const [saving, setSaving] = useState(false)
  const hint = HINTS[form.type]
  const editingChannel = channels.find((c) => c.id === editingId) ?? null
  const patch = (p: Partial<ChannelForm>) => setForm((f) => ({ ...f, ...p }))

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try {
      const r = await nezhaApi.channels.listWithMeta()
      setChannels(r.channels); setEmailConfigured(r.emailConfigured)
    } catch (e) { setLoadError(errMsg(e, '告警通道加载失败')) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const resetForm = useCallback((keepType = true) => {
    setEditingId(null)
    setForm((f) => ({
      name: '', type: keepType ? f.type : 'bark', url: '', secret: '', scope: 'both',
    }))
  }, [])
  function startEdit(c: NotifyChannel) {
    setEditingId(c.id)
    setForm({
      name: c.name, type: (c.type as NotifyChannelType) || 'webhook',
      url: c.url, secret: '', scope: scopeOf(c),
    })
    document.getElementById('channel-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  async function save() {
    if (!form.name.trim() || !form.url.trim()) { toast('名称和地址都要填', 'error'); return }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(), type: form.type, url: form.url.trim(), scope: form.scope,
      }
      // 密钥：新建填了才传；编辑留空 = 不改（清除走单独按钮）
      if (hint.secret && form.secret) payload.secret = form.secret
      if (editingId) {
        await nezhaApi.channels.update(editingId, payload)
        toast('通道已更新')
      } else {
        await nezhaApi.channels.create(payload)
        toast(form.type === 'email' && !emailConfigured
          ? '邮件通道已保存（服务端未配置 Resend，配置前发不出去）'
          : '通道已添加，点「测试」确认能收到')
      }
      resetForm()
      await load()
    } catch (e) { toast(errMsg(e), 'error') } finally { setSaving(false) }
  }
  async function clearSecret() {
    if (!editingId) return
    setBusyId(editingId)
    try {
      await nezhaApi.channels.update(editingId, { secret: '' })
      toast('密钥已清除')
      await load()
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusyId(null) }
  }
  async function toggleEnabled(c: NotifyChannel, next: boolean) {
    setBusyId(c.id)
    try {
      const updated = await nezhaApi.channels.update(c.id, { enabled: next })
      setChannels((list) => list.map((x) => (x.id === c.id ? { ...x, ...updated } : x)))
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusyId(null) }
  }
  async function changeScope(c: NotifyChannel, v: string) {
    const scope = v as NotifyScope
    if (!scope || scope === scopeOf(c)) return
    setBusyId(c.id)
    try {
      const updated = await nezhaApi.channels.update(c.id, { scope })
      setChannels((list) => list.map((x) => (x.id === c.id ? { ...x, ...updated } : x)))
      toast('接收范围已更新')
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusyId(null) }
  }
  async function test(c: NotifyChannel) {
    setBusyId(c.id)
    try {
      const r = await nezhaApi.channels.test(c.id)
      setTestResult((m) => ({
        ...m, [c.id]: { ok: r.ok, message: r.message || (r.ok ? '发送成功' : '发送失败') },
      }))
      toast(r.ok ? '测试通知已发送，去确认收到' : (r.message || '测试发送失败'),
        r.ok ? undefined : 'error')
    } catch (e) {
      setTestResult((m) => ({ ...m, [c.id]: { ok: false, message: errMsg(e) } }))
      toast(errMsg(e), 'error')
    } finally { setBusyId(null) }
  }
  async function doRemove() {
    if (!removing) return
    setBusyId(removing.id)
    try {
      await nezhaApi.channels.remove(removing.id)
      setChannels((list) => list.filter((x) => x.id !== removing.id))
      if (editingId === removing.id) resetForm()
      setRemoving(null)
      toast('通道已删除（绑定它的项将不再收到告警，可在铃铛里重选）')
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusyId(null) }
  }

  return (
    <div className="w-full min-w-0">
      <p className="mb-2.5 text-[13.5px] leading-relaxed text-muted-foreground">
        通道在这里统一维护。服务器 / 服务 / 容器各自点铃铛选通道和规则；
        没单独绑定的项，按通道的「接收范围」收全局告警。
      </p>
      {!loading && !emailConfigured && (
        <div className="mb-2.5 [&>div]:mt-0">
          <NoticeBanner title="邮件通道现在不可用">
            服务端还没配置 Resend 发信（环境变量 RESEND_API_KEY / MAIL_FROM）。
            可以先把收件邮箱存好，配置好后自动能发；配置前测试会明确报失败，不会假装发出。
          </NoticeBanner>
        </div>
      )}
      {loading ? (
        <p className="my-1.5 text-[13.5px] text-muted-foreground">加载中…</p>
      ) : loadError ? (
        <p className="my-1.5 text-[13.5px] text-bad">
          {loadError}{' '}
          <Button type="button" variant="link" size="sm" className="h-auto px-1.5"
            onClick={load}>重试</Button>
        </p>
      ) : (
        <>
          {channels.map((c) => (
            <div key={c.id}
              className={cn('mb-2 min-w-0 rounded-[14px] border border-border bg-surface px-3 py-2.5',
                !c.enabled && 'opacity-60',
                editingId === c.id && 'border-primary/55')}>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <b className="max-w-[46%] truncate text-[13.5px] max-sm:max-w-[62%]">{c.name}</b>
                <Badge variant="outline">{typeLabel(c.type)}</Badge>
                {c.type === 'email' && !emailConfigured && (
                  <Badge variant="outline" className="border-warn/45 text-warn">邮件未配置</Badge>
                )}
                {!c.enabled && <Badge variant="outline">已停用</Badge>}
                <Hint label={c.url}>
                  <span className="min-w-0 flex-[1_1_140px] truncate text-[12.5px] text-muted-foreground max-sm:flex-basis-full">
                    {c.url}
                  </span>
                </Hint>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex w-32 shrink-0 max-sm:w-[118px]">
                  <AppSelect value={scopeOf(c)} ariaLabel="接收范围" options={SCOPE_OPTIONS}
                    disabled={busyId === c.id} onChange={(v) => changeScope(c, v)}
                    className="h-[34px] text-[13.5px]" />
                </span>
                <Switch checked={c.enabled} disabled={busyId === c.id}
                  aria-label={c.enabled ? '停用通道' : '启用通道'}
                  onCheckedChange={(v) => toggleEnabled(c, v)} className="ml-0.5" />
                <Button variant="outline" size="sm" disabled={busyId === c.id} onClick={() => test(c)}>
                  测试
                </Button>
                <Button variant="outline" size="sm" disabled={busyId === c.id} onClick={() => startEdit(c)}>
                  编辑
                </Button>
                <Button variant="destructive" size="sm" disabled={busyId === c.id}
                  onClick={() => setRemoving(c)}>删除</Button>
              </div>
              {testResult[c.id] && (
                <p className={cn('mt-[7px] text-[12.5px] text-ok [overflow-wrap:anywhere]',
                  !testResult[c.id].ok && 'text-bad')}>
                  {testResult[c.id].ok ? '✓' : '✗'} {testResult[c.id].message}
                </p>
              )}
            </div>
          ))}
          {!channels.length && (
            <p className="my-1.5 text-[13.5px] text-muted-foreground">
              还没有告警通道，在下面添加第一个（推荐 Bark，手机即时推送）。
            </p>
          )}

          <form noValidate id="channel-form" className="mt-3.5 border-t border-border pt-3"
            onSubmit={(e) => { e.preventDefault(); if (!form.name.trim()) { toast('请填写名称', 'error'); return } if (!form.url.trim()) { toast('请填写地址', 'error'); return } void save() }}>
            <div className="mb-2.5 flex items-center gap-2.5 text-[13.5px]">
              <b>{editingId ? '编辑通道' : '添加通道'}</b>
              {editingId && (
                <Button type="button" variant="link" size="sm" className="h-auto px-1.5" onClick={() => resetForm()}>
                  取消编辑
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field label="名称">
                <Input value={form.name} placeholder="如 我的 iPhone"
                  onChange={(e) => patch({ name: e.target.value })} />
              </Field>
              <Field label="类型">
                <AppSelect value={form.type} ariaLabel="通道类型" options={TYPE_OPTIONS}
                  onChange={(v) => patch({ type: v as NotifyChannelType })} />
              </Field>
              <Field label={hint.urlLabel} className="sm:col-span-2">
                <Input value={form.url} placeholder={hint.urlPlaceholder} autoComplete="off"
                  onChange={(e) => patch({ url: e.target.value })} />
              </Field>
              {hint.secret && (
                <Field label={hint.secretLabel} className="sm:col-span-2">
                  <Input type="password" value={form.secret} autoComplete="off"
                    placeholder={editingChannel?.hasSecret ? '已设置，留空不改' : hint.secretPlaceholder}
                    onChange={(e) => patch({ secret: e.target.value })} />
                </Field>
              )}
              <Field label="接收范围（全局）">
                <AppSelect value={form.scope} ariaLabel="接收范围" options={SCOPE_OPTIONS}
                  onChange={(v) => patch({ scope: v as NotifyScope })} />
              </Field>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-faint [overflow-wrap:anywhere]">
              {hint.hint}
            </p>
            {form.type === 'email' && !emailConfigured && (
              <p className="mt-2.5 text-[12.5px] leading-relaxed text-warn">
                注意：服务端未配置 Resend，邮件现在发不出去（保存可以，测试会报失败）。
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              {editingChannel?.hasSecret && hint.secret && (
                <Button type="button" variant="outline" size="sm"
                  disabled={busyId === editingId} onClick={clearSecret}>
                  清除已存密钥
                </Button>
              )}
              <span className="flex-1" />
              <Button disabled={saving}>
                {saving ? '保存中…' : editingId ? '保存修改' : '添加通道'}
              </Button>
            </div>
          </form>
        </>
      )}

      <ConfirmDialog
        open={!!removing}
        title="删除告警通道？"
        body={removing
          ? `将删除通道「${removing.name}」（${typeLabel(removing.type)}）。绑定它的服务器/服务/容器将不再收到告警，需要在各自铃铛里重选通道。`
          : ''}
        label="确认删除" danger
        busy={!!removing && busyId === removing.id}
        onClose={() => setRemoving(null)}
        onConfirm={doRemove}
      />
    </div>
  )
}
