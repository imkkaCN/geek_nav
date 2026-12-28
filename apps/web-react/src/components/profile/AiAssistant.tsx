'use client'
// 内置 AI 助手：用户自填 OpenAI 兼容模型 Key，站内对话整理五类内容。
// 写操作先出确认卡，确认后才写入（服务端快照+幂等）。非流式，加载状态等待。
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Check, ClipboardPaste, KeyRound, Loader2, Send, Settings2, Trash2, X } from 'lucide-react'
import { assistantApi, type AiConfigView, type AiPendingActionView } from '@/api/assistant'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { toast } from '@/components/common/toast'
import Markdown from '@/components/content/Markdown'
import { cn } from '@/lib/utils'

interface Msg {
  role: 'user' | 'assistant'
  content: string
  pending?: AiPendingActionView | null
  pendingState?: 'waiting' | 'done' | 'cancelled'
}

const EXAMPLES = [
  '把这几个链接收藏到工具分组：https://example.com',
  '帮我记两个待办：明天交电费、周五买牛奶',
  '我收藏过哪些查 IP 的网站？',
  '看看我的待办，哪些过期了？',
]

export default function AiAssistant({ onUsePasteImport }: { onUsePasteImport?: () => void }) {
  const [config, setConfig] = useState<AiConfigView | null>(null)
  const [loading, setLoading] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  // 表单
  const [provider, setProvider] = useState('doubao')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)
  // 聊天
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [actingId, setActingId] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const applyConfig = useCallback((c: AiConfigView) => {
    setConfig(c)
    if (c.configured) {
      setProvider(c.provider ?? 'custom')
      setBaseUrl(c.baseUrl ?? '')
      setModel(c.model ?? '')
    } else {
      const p = c.presets[0]
      if (p) { setProvider(p.id); setBaseUrl(p.baseUrl); setModel(p.model) }
    }
    setApiKey('')
  }, [])

  useEffect(() => {
    assistantApi.getConfig()
      .then(applyConfig)
      .catch(() => setConfig({ configured: false, presets: [] }))
      .finally(() => setLoading(false))
  }, [applyConfig])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, sending])

  const pickPreset = (id: string) => {
    setProvider(id)
    setTestResult(null)
    const p = config?.presets.find((x) => x.id === id)
    if (p) { setBaseUrl(p.baseUrl); setModel(p.model) }
  }
  const presetHint = config?.presets.find((x) => x.id === provider)?.hint

  const test = async () => {
    setTesting(true); setTestResult(null)
    try {
      const r = await assistantApi.testConfig({
        provider, baseUrl: baseUrl.trim(), model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      })
      setTestResult(r.message)
    } catch (e) {
      setTestResult(e instanceof Error ? e.message : '测试失败')
    } finally { setTesting(false) }
  }

  const save = async () => {
    if (!baseUrl.trim() || !model.trim()) { toast('接口地址和模型名都要填', 'error'); return }
    if (!config?.configured && !apiKey.trim()) { toast('请填写模型 Key', 'error'); return }
    setSaving(true)
    try {
      const c = await assistantApi.saveConfig({
        provider, baseUrl: baseUrl.trim(), model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      })
      applyConfig(c)
      setShowSettings(false)
      setTestResult(null)
      toast('已保存，可以开始对话')
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally { setSaving(false) }
  }

  const removeConfig = async () => {
    try {
      await assistantApi.deleteConfig()
      const c = await assistantApi.getConfig()
      applyConfig(c)
      setMessages([])
      setShowSettings(false)
      toast('已删除模型配置')
    } catch (e) { toast(e instanceof Error ? e.message : '删除失败', 'error') }
  }

  const send = async (text?: string) => {
    const content = (text ?? input).trim()
    if (!content || sending) return
    const next: Msg[] = [...messages, { role: 'user', content }]
    setMessages(next)
    setInput('')
    setSending(true)
    try {
      const history = next.slice(-20).map((m) => ({ role: m.role, content: m.content }))
      const r = await assistantApi.chat(history)
      setMessages([...next, {
        role: 'assistant', content: r.reply,
        pending: r.pendingAction, pendingState: r.pendingAction ? 'waiting' : undefined,
      }])
    } catch (e) {
      setMessages([...next, {
        role: 'assistant',
        content: e instanceof Error ? e.message : '请求失败，请稍后再试。',
      }])
    } finally { setSending(false) }
  }

  const act = async (msg: Msg, confirm: boolean) => {
    if (!msg.pending || actingId) return
    setActingId(msg.pending.id)
    try {
      if (confirm) {
        const r = await assistantApi.confirmAction(msg.pending.id)
        setMessages((ms) => [
          ...ms.map((m) => (m.pending?.id === msg.pending!.id ? { ...m, pendingState: 'done' as const } : m)),
          { role: 'assistant', content: `✅ ${r.results.join('\n')}` },
        ])
      } else {
        await assistantApi.cancelAction(msg.pending.id)
        setMessages((ms) => ms.map((m) => (
          m.pending?.id === msg.pending!.id ? { ...m, pendingState: 'cancelled' as const } : m)))
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error')
    } finally { setActingId(null) }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> 加载中…
      </div>
    )
  }

  const settingsForm = (
    <div className="space-y-4">
      {!config?.configured && (
        <ol className="grid gap-2 text-[13px] text-muted-foreground sm:grid-cols-3">
          {['选服务商，去官网建 Key', '填 Key，点测试连接', '保存后直接对话整理'].map((s, i) => (
            <li key={s} className="rounded-md border border-border bg-surface-2 px-3 py-2">
              <span className="mr-1.5 font-semibold text-foreground">{i + 1}</span>{s}
            </li>
          ))}
        </ol>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ai-provider">服务商</Label>
          <Select value={provider} onValueChange={pickPreset}>
            <SelectTrigger id="ai-provider" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(config?.presets ?? []).map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ai-model">模型名</Label>
          <Input id="ai-model" value={model} onChange={(e) => setModel(e.target.value)}
            placeholder="以服务商官网为准" autoComplete="off" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ai-base-url">接口地址</Label>
        <Input id="ai-base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://…" autoComplete="off" inputMode="url" />
        {presetHint && <p className="text-[12px] text-muted-foreground">{presetHint}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ai-key">模型 Key</Label>
        <Input id="ai-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)}
          placeholder={config?.configured ? `已保存 ${config.keyMask ?? ''}，留空不改` : 'sk-…'}
          autoComplete="off" />
        <p className="text-[12px] text-muted-foreground">加密保存在你的服务器上，只用于调用你选的模型，不回传页面。</p>
      </div>
      {testResult && (
        <p className="rounded-md border border-border bg-surface-2 px-3 py-2 text-[13px]">{testResult}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={test} disabled={testing || saving}>
          {testing ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
          测试连接
        </Button>
        <Button type="button" onClick={save} disabled={saving || testing}>
          {saving && <Loader2 className="size-4 animate-spin" />}保存
        </Button>
        {config?.configured && (
          <Button type="button" variant="ghost" className="text-muted-foreground" onClick={removeConfig}>
            <Trash2 className="size-4" />删除配置
          </Button>
        )}
      </div>
      {!config?.configured && (
        <p className="text-[13px] text-muted-foreground">
          不想填 Key？
          {onUsePasteImport ? (
            <Button type="button" variant="link" className="h-auto px-1 py-0 text-[13px]" onClick={onUsePasteImport}>
              <ClipboardPaste className="size-3.5" />改用粘贴导入
            </Button>
          ) : '也可以用 AI 接入里的粘贴导入，把聊天 AI 生成的内容粘进来。'}
        </p>
      )}
    </div>
  )

  if (!config?.configured) return settingsForm

  return (
    <div className="flex min-h-[calc(92dvh-230px)] flex-col max-md:min-h-[calc(100dvh-270px)]">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <Bot className="size-4 shrink-0" />
        <span className="min-w-0 truncate">
          {config.presets.find((p) => p.id === config.provider)?.label ?? config.provider}
          {' · '}{config.model}{' · '}{config.keyMask}
        </span>
        <Button type="button" variant="ghost" size="sm" className="ml-auto"
          onClick={() => setShowSettings((v) => !v)}>
          <Settings2 className="size-4" />{showSettings ? '收起' : '设置'}
        </Button>
      </div>
      {showSettings && <div className="mb-4 rounded-md border border-border p-4">{settingsForm}</div>}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1">
        {messages.length === 0 && (
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              直接说要整理什么。写入前会先给你确认卡，确认后才落库（自动存快照，可恢复）。
            </p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <Button key={ex} type="button" variant="outline" size="sm"
                  className="h-auto max-w-full whitespace-normal text-left font-normal"
                  onClick={() => send(ex)}>
                  {ex}
                </Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn(
              'max-w-[88%] min-w-0 rounded-md px-3.5 py-2.5 text-sm max-md:max-w-[94%]',
              m.role === 'user'
                ? 'bg-foreground text-background'
                : 'border border-border bg-surface-2',
            )}>
              {m.role === 'user'
                ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.content}</p>
                : <Markdown content={m.content} className="text-sm leading-relaxed" />}
              {m.pending && (
                <div className="mt-3 rounded-md border border-border bg-background p-3">
                  <p className="mb-1.5 text-[13px] font-semibold">待确认操作</p>
                  <ul className="list-disc space-y-1 pl-5 text-[13px]">
                    {m.pending.items.map((it, j) => <li key={j}>{it.text}</li>)}
                  </ul>
                  {m.pendingState === 'waiting' ? (
                    <div className="mt-3 flex gap-2">
                      <Button type="button" size="sm" disabled={actingId === m.pending.id}
                        onClick={() => act(m, true)}>
                        {actingId === m.pending.id
                          ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                        确认写入
                      </Button>
                      <Button type="button" size="sm" variant="outline" disabled={actingId === m.pending.id}
                        onClick={() => act(m, false)}>
                        <X className="size-4" />取消
                      </Button>
                    </div>
                  ) : (
                    <p className="mt-2 text-[12px] text-muted-foreground">
                      {m.pendingState === 'done' ? '已确认写入' : '已取消，未写入'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />模型思考中，可能要查你的内容，稍等…
          </div>
        )}
      </div>

      <div className="mt-3 flex items-end gap-2">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault(); send()
            }
          }}
          placeholder="说要整理什么…（Enter 发送）"
          rows={2}
          className="min-h-[52px] flex-1 resize-none"
          aria-label="给 AI 助手发消息"
        />
        <Button type="button" onClick={() => send()} disabled={sending || !input.trim()}
          className="h-[52px] shrink-0 px-4">
          {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          <span className="max-md:hidden">发送</span>
        </Button>
      </div>
    </div>
  )
}
