'use client'
// base: shadcn/ui + animate-ui motion
import { useEffect, useState } from 'react'
import { Fingerprint, Trash2 } from 'lucide-react'
import * as authApi from '@/api/auth'
import type { PasskeyItem } from '@/api/auth'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { fmtDateTime } from '@/utils/datetime'

/** 个人中心 Passkey 管理：绑定本设备 / 查看 / 删除 */
export default function PasskeyManager() {
  const [items, setItems] = useState<PasskeyItem[]>([])
  const [busy, setBusy] = useState(false)
  const load = () => { void authApi.fetchPasskeys().then(setItems).catch(() => setItems([])) }
  useEffect(load, [])

  async function add() {
    setBusy(true)
    try {
      await authApi.passkeyRegister()
      toast('Passkey 已绑定')
      load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '绑定失败，请重试')
    } finally { setBusy(false) }
  }
  async function remove(id: number) {
    setBusy(true)
    try {
      await authApi.deletePasskey(id)
      toast('已删除')
      load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除失败')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-[12.5px] text-muted-foreground">绑定后可用指纹 / 面容免密登录</span>
      {items.map((it) => (
        <div key={it.id} className="flex items-center gap-2 text-[13.5px]">
          <Fingerprint size={16} aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            {it.name}{it.backedUp ? ' · 已同步' : ''}
            <span className="text-muted-foreground"> · {fmtDateTime(it.createdAt)}</span>
          </span>
          <Button variant="ghost" size="icon" disabled={busy} aria-label="删除 Passkey"
            onClick={() => void remove(it.id)}>
            <Trash2 size={15} />
          </Button>
        </div>
      ))}
      <div className="flex pt-1">
        <Button variant="outline" disabled={busy} onClick={() => void add()}
          className="max-sm:min-h-11 max-sm:w-full">
          <Fingerprint size={16} aria-hidden />绑定本设备 Passkey
        </Button>
      </div>
    </div>
  )
}
