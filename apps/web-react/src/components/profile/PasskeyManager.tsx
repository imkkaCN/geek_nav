'use client'
// base: shadcn/ui + animate-ui motion
import { useEffect, useState } from 'react'
import { Fingerprint, Trash2 } from 'lucide-react'
import * as authApi from '@/api/auth'
import type { PasskeyItem } from '@/api/auth'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { fmtDateTime } from '@/utils/datetime'
import { useAuthStore } from '@/stores/auth'

/** 个人中心 Passkey 管理：绑定本设备 / 查看 / 删除 */
export default function PasskeyManager() {
  const user = useAuthStore((s) => s.user)
  const [items, setItems] = useState<PasskeyItem[]>([])
  const [busy, setBusy] = useState(false)
  const load = () => { void authApi.fetchPasskeys().then(setItems).catch(() => setItems([])) }
  useEffect(load, [])

  async function add() {
    setBusy(true)
    try {
      await authApi.passkeyRegister('bind')
      toast('Passkey 已绑定')
      load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '绑定失败，请重试', 'error')
    } finally { setBusy(false) }
  }
  // 唯一登录方式预检（后端同样强制）：最后一个 Passkey 且无邮箱/用户名+密码/Google/GitHub 时禁止删除
  const soleLoginMethod = items.length === 1 && !!user && user.hasPassword !== undefined
    && !user.email && !(user.hasPassword && user.username) && !user.hasGoogle && !user.hasGithub
  async function remove(id: number) {
    if (soleLoginMethod) {
      toast('这是当前账号唯一的登录方式，删除后将无法登录。请先绑定邮箱（绑定后也可设置密码），再删除 Passkey', 'error')
      return
    }
    setBusy(true)
    try {
      await authApi.deletePasskey(id)
      toast('已删除')
      load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除失败', 'error')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-[12.5px] text-muted-foreground">绑定后可用指纹 / 面容免密登录</span>
      {soleLoginMethod && (
        <span className="text-[12.5px] text-warn">这是当前账号唯一的登录方式，删除前请先到「资料」绑定邮箱（绑定后也可设置密码）。</span>
      )}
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
