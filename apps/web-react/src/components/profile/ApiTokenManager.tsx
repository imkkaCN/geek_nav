'use client'
// API token 管理：只给知识库读写（notes:read/write），明文创建时只显示一次，库里只有哈希。
import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import { apiTokensApi } from '@/api/content'
import type { ApiTokenDto } from '@/api/types'
import { errMsg } from '@/utils/permissions'
import { fmtDateTimeShort } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { CopyButton } from '@/components/common/CopyButton'
import { Field } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { ConfirmDialog, OpsDialog, Spinner } from '@/components/ops/shared'

export default function ApiTokenManager() {
  const [tokens, setTokens] = useState<ApiTokenDto[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [created, setCreated] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiTokenDto | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try { setTokens(await apiTokensApi.list()) }
    catch (e) { toast(errMsg(e, '加载令牌失败'), 'error') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function create() {
    if (!name.trim()) { toast('请填写令牌名称', 'error'); return }
    setBusy(true)
    try {
      const res = await apiTokensApi.create({ name: name.trim() })
      setCreated(res.token)
      setName('')
      await load()
    } catch (e) { toast(errMsg(e), 'error') }
    finally { setBusy(false) }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <p className="text-[13.5px] text-muted-foreground">
        给 Muse 等外部工具沉淀知识用。令牌只能读写知识库条目（notes:read / notes:write），
        不能访问服务器、个人中心等其他接口。明文只在创建时显示一次，请存到安全的地方。
      </p>
      <div className="flex flex-wrap items-end gap-2.5">
        <Field label="令牌名称" className="min-w-[220px] flex-1">
          <Input value={name} maxLength={128} placeholder="如：Muse 知识库"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void create() }} />
        </Field>
        <Button disabled={busy} onClick={create}>
          {busy ? <Spinner /> : <Plus />}创建令牌
        </Button>
      </div>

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
                  <p className="text-[12.5px] text-faint">
                    {t.scopes} · 创建 {fmtDateTimeShort(t.createdAt)}
                    {t.lastUsedAt ? ` · 最后使用 ${fmtDateTimeShort(t.lastUsedAt)}` : ' · 未使用'}
                    {t.expiresAt ? ` · 过期 ${fmtDateTimeShort(t.expiresAt)}` : ''}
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
            <Alert className="border-border bg-surface-2 px-3.5 py-2.5">
              <AlertDescription className="text-[13.5px]">
                明文只显示这一次，关闭后无法再查看。丢了只能吊销重建。
              </AlertDescription>
            </Alert>
            <code className="block rounded-md border border-border bg-surface-2 px-3.5 py-2.5 font-mono text-[13px] break-all">
              {created}
            </code>
            <CopyButton variant="outline" label="复制令牌" text={created} okMsg="令牌已复制"
              fallbackTitle="复制 API 令牌" />
          </div>
        </OpsDialog>
      )}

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
