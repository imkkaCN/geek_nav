'use client'
// API token 管理：五类个人内容（知识库/书签/提示词/Skill/待办）读写勾选，默认全选；
// 服务器相关永远不在选项里。明文创建时只显示一次，库里只有哈希。
import { useCallback, useEffect, useId, useState } from 'react'
import { KeyRound, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { apiTokensApi } from '@/api/content'
import type { ApiTokenDto } from '@/api/types'
import { errMsg } from '@/utils/permissions'
import { fmtDateTimeShort } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { CopyButton } from '@/components/common/CopyButton'
import { AppSelect, Field } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { ConfirmDialog, OpsDialog, Spinner } from '@/components/ops/shared'
import ApiDocs, { API_RESOURCE_LABELS, buildAiInstruction, buildSkillInstallInstruction } from '@/components/profile/ApiDocs'
import { fetchDirectBaseUrl } from '@/lib/direct-base'

const RESOURCES = Object.keys(API_RESOURCE_LABELS)
const ALL_SCOPES = RESOURCES.flatMap((r) => [`${r}:read`, `${r}:write`])

function scopeLabel(scopes: string): string {
  return scopes.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [r, a] = x.split(':')
    return `${API_RESOURCE_LABELS[r] ?? r}${a === 'read' ? '读' : '写'}`
  }).join('、')
}

/** 令牌到期文案：永不过期（旧令牌无 expiresAt 同样兼容）/ 还剩 N 天 / 已过期 */
function expiryLabel(t: ApiTokenDto): string {
  if (!t.expiresAt) return '永不过期'
  const ms = new Date(t.expiresAt).getTime() - Date.now()
  if (ms <= 0) return `已过期（${fmtDateTimeShort(t.expiresAt)}）`
  const days = Math.ceil(ms / 86400000)
  return `${fmtDateTimeShort(t.expiresAt)} 过期，还剩 ${days} 天`
}

export default function ApiTokenManager({ hideDocs = false }: { hideDocs?: boolean }) {
  const [directBase, setDirectBase] = useState<string | null>(null)
  useEffect(() => { void fetchDirectBaseUrl().then(setDirectBase) }, [])
  const copyOrigin = directBase || window.location.origin
  const [tokens, setTokens] = useState<ApiTokenDto[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [created, setCreated] = useState<{ token: string; scopes: string[] } | null>(null)
  const [scopes, setScopes] = useState<string[]>(ALL_SCOPES)
  // 有效期像 GitHub：默认 90 天，可选 7/30/60/90/自定义日期/永不过期
  const [expiry, setExpiry] = useState('90')
  const [customDate, setCustomDate] = useState('')
  const [revoking, setRevoking] = useState<ApiTokenDto | null>(null)
  const scopeIdPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '')

  const load = useCallback(async () => {
    setLoading(true)
    try { setTokens(await apiTokensApi.list()) }
    catch (e) { toast(errMsg(e, '加载令牌失败'), 'error') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  function setScope(scope: string, on: boolean) {
    setScopes((prev) => on
      ? (prev.includes(scope) ? prev : [...prev, scope])
      : prev.filter((x) => x !== scope))
  }

  async function create() {
    if (!name.trim()) { toast('请填写令牌名称', 'error'); return }
    if (!scopes.length) { toast('至少勾选一项权限范围', 'error'); return }
    let expiresAt: string | undefined
    if (expiry === 'custom') {
      if (!customDate) { toast('请选择过期日期', 'error'); return }
      const end = new Date(`${customDate}T23:59:59`)
      if (Number.isNaN(end.getTime()) || end.getTime() <= Date.now()) {
        toast('过期日期必须在今天之后', 'error'); return
      }
      expiresAt = end.toISOString()
    } else if (expiry !== 'never') {
      expiresAt = new Date(Date.now() + parseInt(expiry, 10) * 86400000).toISOString()
    }
    setBusy(true)
    try {
      const res = await apiTokensApi.create({
        name: name.trim(), scopes,
        ...(expiresAt ? { expiresAt } : {}),
      })
      setCreated({ token: res.token, scopes: res.scopes.split(',') })
      setName('')
      await load()
    } catch (e) { toast(errMsg(e), 'error') }
    finally { setBusy(false) }
  }

  return (
    <div className="flex w-full min-w-0 max-w-full flex-col gap-5">
      <p className="text-[13px] text-muted-foreground">
        令牌是给 AI 的钥匙，只碰你的个人内容，碰不到服务器。明文只显示一次。
      </p>
      <div className="flex flex-wrap items-end gap-2.5">
        <Field label="令牌名称" className="min-w-[220px] flex-1">
          <Input value={name} maxLength={128} placeholder="如：AI 工具"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void create() }} />
        </Field>
        <Field label="有效期" className="w-[150px]">
          <AppSelect value={expiry} onChange={setExpiry} ariaLabel="令牌有效期"
            options={[
              { value: '7', label: '7 天' },
              { value: '30', label: '30 天' },
              { value: '60', label: '60 天' },
              { value: '90', label: '90 天（推荐）' },
              { value: 'custom', label: '自定义日期' },
              { value: 'never', label: '永不过期' },
            ]} />
        </Field>
        {expiry === 'custom' && (
          <Field label="过期日期" className="w-[170px]">
            <Input type="date" value={customDate}
              min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
              onChange={(e) => setCustomDate(e.target.value)} />
          </Field>
        )}
        <Button disabled={busy} onClick={create}>
          {busy ? <Spinner /> : <Plus />}创建令牌
        </Button>
      </div>

      <Field label="权限范围（默认全选）">
        <div className="flex flex-col">
          {RESOURCES.map((r) => (
            <div key={r}
              className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-border py-2 last:border-b-0">
              <span className="w-28 shrink-0 text-[13.5px]">{API_RESOURCE_LABELS[r]}</span>
              {(['read', 'write'] as const).map((a) => {
                const scope = `${r}:${a}`
                const id = `${scopeIdPrefix}-${r}-${a}`
                return (
                  <span key={scope} className="flex items-center gap-2">
                    <Checkbox id={id} checked={scopes.includes(scope)}
                      aria-label={`${API_RESOURCE_LABELS[r]}${a === 'read' ? '读' : '写'}`}
                      onCheckedChange={(v) => setScope(scope, v === true)} />
                    <Label htmlFor={id} className="cursor-pointer text-[13.5px] font-normal">
                      {a === 'read' ? '读' : '写'}
                    </Label>
                  </span>
                )
              })}
            </div>
          ))}
          <p className="pt-2 text-[12.5px] text-muted-foreground">打勾就是允许。</p>
        </div>
      </Field>

      {loading ? (
        <p className="flex items-center gap-2 text-muted-foreground"><Spinner />加载中…</p>
      ) : !tokens.length ? (
        <p className="text-muted-foreground">还没有 API 令牌。</p>
      ) : (
        <div className="flex flex-col gap-2">
          {tokens.map((t) => {
            const dead = !!t.revokedAt || (!!t.expiresAt && new Date(t.expiresAt).getTime() <= Date.now())
            return (
              <div key={t.id}
                className="flex flex-wrap items-center gap-2.5 rounded-md border border-border bg-surface px-3.5 py-2.5">
                <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{t.name}</p>
                  <p className="text-[12.5px] text-faint">{scopeLabel(t.scopes)}</p>
                  <p className="text-[12.5px] text-faint">
                    创建 {fmtDateTimeShort(t.createdAt)}
                    {t.lastUsedAt ? ` · 最后使用 ${fmtDateTimeShort(t.lastUsedAt)}` : ' · 未使用'}
                    {` · ${expiryLabel(t)}`}
                  </p>
                </div>
                <Badge variant="outline">{t.revokedAt ? '已吊销' : dead ? '已过期' : '有效'}</Badge>
                {!t.revokedAt && (
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => setRevoking(t)}>
                    <Trash2 />吊销
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {created && (
        <OpsDialog title="令牌已创建" wide={false} onClose={() => setCreated(null)}
          footer={(
            <>
              <span className="flex-1" />
              <Button onClick={() => setCreated(null)}>我已保存</Button>
            </>
          )}>
          <div className="flex flex-col gap-3">
            <p className="flex items-center justify-center gap-1.5 text-center text-[13.5px] font-medium text-amber-500">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              明文只显示这一次，记得保存。
            </p>
            <code className="block rounded-md border border-border bg-surface-2 px-3.5 py-2.5 font-mono text-[13px] break-all">
              {created.token}
            </code>
            <CopyButton variant="outline" label="复制令牌" text={created.token} okMsg="令牌已复制"
              fallbackTitle="复制 API 令牌" />
            <CopyButton variant="outline" label="复制 API 文档（含令牌）"
              getText={() => buildAiInstruction(copyOrigin, created.token, created.scopes)}
              okMsg="完整文档已复制（含令牌），粘贴给 AI 工具就能直接用"
              fallbackTitle="复制 API 文档" />
            <CopyButton variant="outline" label="复制一句话装 Skill（含令牌）"
              getText={() => buildSkillInstallInstruction(copyOrigin, created.token)}
              okMsg="已复制（含令牌），粘贴给 AI 它就能自己装好 Skill"
              fallbackTitle="复制一句话给 AI" />
          </div>
        </OpsDialog>
      )}

      {!hideDocs && <ApiDocs />}

      <ConfirmDialog open={!!revoking} title="吊销令牌？"
        body={`「${revoking?.name ?? ''}」吊销后立即失效，使用它的工具将无法再读写知识库。`}
        label={busy ? '处理中…' : '吊销'} danger busy={busy}
        onClose={() => setRevoking(null)}
        onConfirm={async () => {
          if (!revoking) return
          setBusy(true)
          try {
            await apiTokensApi.revoke(revoking.id)
            setRevoking(null)
            await load()
            toast('令牌已吊销')
          } catch (e) { toast(errMsg(e), 'error') }
          finally { setBusy(false) }
        }} />
    </div>
  )
}
