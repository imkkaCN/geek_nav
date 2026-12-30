'use client'
import { useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/common/toast'
import LoginCard from './LoginCard'
import SiteLogo from '@/components/common/SiteLogo'
import { useSettingsStore } from '@/stores/settings'
import { X } from 'lucide-react'

/** 未登录点顶栏「登录」弹出的登录卡片：卡内可注册（邮箱/Google/账号密码）。
 *  顶部手柄/标题区可上下拖动：下拉超过阈值（或快速甩下）关闭，不够回弹。 */
export default function LoginModal({ open, onClose, redirect, onDone }: { open: boolean; onClose: () => void; redirect?: string; onDone?: () => void }) {
  const siteTitle = useSettingsStore((s) => s.siteTitle)
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ y: number; t: number; id: number } | null>(null)

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    start.current = { y: e.clientY, t: performance.now(), id: e.pointerId }
    setDragging(true)
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current
    if (!s || e.pointerId !== s.id) return
    const dy = e.clientY - s.y
    // 上拖有阻尼，下拖跟手
    setDragY(dy >= 0 ? dy : dy * 0.25)
  }
  const endDrag = (e: React.PointerEvent) => {
    const s = start.current
    if (!s || e.pointerId !== s.id) return
    const dy = e.clientY - s.y
    const velocity = dy / Math.max(1, performance.now() - s.t) // px/ms
    start.current = null
    setDragging(false)
    if (dy > 90 || (dy > 40 && velocity > 0.5)) {
      setDragY(0)
      onClose()
    } else {
      setDragY(0) // 回弹（靠下方 transition）
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent aria-label="登录" showCloseButton={false} closeOnOutside
        onEscapeKeyDown={(e) => { e.preventDefault(); onClose() }}
        className="max-h-[min(92dvh,860px)] gap-0 overflow-visible border-0 bg-transparent p-0 shadow-none sm:max-w-[420px] max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[94dvh] max-sm:max-w-none max-sm:translate-y-0 [&>span[aria-hidden]]:hidden">
        {/* 外壳在拖拽层上，整卡跟手移动（DialogContent 的 transform 被 motion 占用） */}
        <div data-login-card className="relative flex max-h-[inherit] min-h-0 flex-col overflow-hidden rounded-[22px] max-sm:rounded-b-none"
          style={{
            transform: dragY ? `translateY(${dragY}px)` : undefined,
            transition: dragging ? 'none' : 'transform .28s cubic-bezier(.22,1,.36,1)',
          }}>
          <button type="button" aria-label="关闭" onClick={onClose}
            className="pointer-events-auto absolute top-3 right-3 z-20 grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground">
            <X size={18} />
          </button>
          <div className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing"
            onPointerDown={onPointerDown} onPointerMove={onPointerMove}
            onPointerUp={endDrag} onPointerCancel={endDrag}>
            <div aria-hidden className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-foreground/20" />
            <div className="flex flex-col items-center gap-2.5 px-6 pt-5 text-center max-sm:px-[18px]">
              <SiteLogo draggable={false} className="size-[52px] shrink-0 object-contain" />
              <DialogTitle className="text-[20px] font-bold">登录 {siteTitle.trim() || 'GeekNav'}</DialogTitle>
              <DialogDescription className="sr-only">选择登录方式</DialogDescription>
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto [scrollbar-width:thin]">
            <LoginCard hideHeading redirect={redirect} className="px-6 pt-2 pb-[26px] max-sm:px-[18px] max-sm:pb-[calc(22px+env(safe-area-inset-bottom))]"
              onDone={() => { toast('登录成功'); if (onDone) onDone(); else onClose() }} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
