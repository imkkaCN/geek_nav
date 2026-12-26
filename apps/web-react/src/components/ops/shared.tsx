'use client'
// base: shadcn/ui + animate-ui motion（Button/Dialog/Badge/Alert 原语 + 按压/入场动效；
// 本文件只做 ops 页共享小件，不引入 Cult 展示组件）
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bell, Check, Copy, LayoutGrid, List } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { motion, useReducedMotion } from 'motion/react'
import { Card } from '@/components/ui/card'
import { Spinner as UiSpinner } from '@/components/ui/spinner'
import { Hint } from '@/components/common/hint'
import { OPS_ENABLE_COMMAND } from '@/api/ops'
import { toast } from '@/components/common/toast'
import type { PageView } from '@/stores/settings'
import { cn } from '@/lib/utils'

/** 卡片/列表切换（shadcn ToggleGroup；选择持久化在 settings store prefs）
 * 滑块不用 animate-ui 的 surface 层（它按帧重绘 x/宽/圆角，切换中间仍闪直角），
 * 改自绘一颗 transform-only 滑块：宽高/圆角恒定（76×28、rounded-md 6px），
 * 只平移 x（0 ↔ 78 = 项宽 76 + gap 2），任何一帧都是完整圆角。
 * 两项等宽 + 字重恒定 semibold，整组宽度不跳；按钮背景全透明，
 * animate-ui surface 读到透明色不绘制，选中底色只由滑块承担。
 * 同心圆角：外框 = 内丸 6 + 边框 1 + 内边距 2 = 9px。 */
export function ViewToggle({ value, onChange }: { value: PageView; onChange: (v: PageView) => void }) {
  const reduce = useReducedMotion()
  return (
    <ToggleGroup type="single" value={value} aria-label="展示方式"
      onValueChange={(v) => { if (v) onChange(v as PageView) }}
      className="relative gap-0.5 rounded-[9px] border border-border bg-surface p-0.5">
      <motion.span aria-hidden
        className="pointer-events-none absolute top-0.5 left-0.5 h-7 w-[76px] rounded-md bg-foreground"
        initial={false}
        animate={{ x: value === 'list' ? 78 : 0 }}
        transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 42 }} />
      {([
        { v: 'card' as const, label: '卡片', Icon: LayoutGrid },
        { v: 'list' as const, label: '列表', Icon: List },
      ]).map(({ v, label, Icon }) => (
        <ToggleGroupItem key={v} value={v} size="sm"
          className="relative z-10 h-7 w-[76px] flex-none justify-center rounded-md bg-transparent px-3 text-[12.5px] font-semibold transition-[color] hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:hover:bg-transparent data-[state=off]:hover:bg-transparent">
          <Icon />{label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** 每项告警铃铛：已单独绑定=品牌紫+圆点，未绑定=灰（走全局配置）。点击打开绑定弹窗。 */
export function AlertBell({ bound, label, onClick }: { bound?: boolean; label?: string; onClick: () => void }) {
  return (
    <Hint label={bound ? '已单独设置告警通道/规则，点击修改' : '告警设置（当前走全局配置）'}>
      <Button type="button" variant="ghost" size="icon-sm" onClick={(e) => { e.stopPropagation(); onClick() }}
        aria-label={label || '告警设置'}
        className={cn('relative shrink-0 rounded-full text-faint hover:text-foreground',
          bound && 'text-primary')}>
        <Bell className="size-[17px]" />
        {bound && <i aria-hidden className="absolute top-1.5 right-1.5 size-[7px] rounded-full bg-primary ring-2 ring-background" />}
      </Button>
    </Hint>
  )
}

/** 状态点：运行绿 / 停止灰 / 异常红 / 暂停黄（对齐 Vue stateClass） */
export type StateKind = 'ok' | 'off' | 'warn' | 'bad'
export function StateDot({ kind }: { kind: StateKind }) {
  return (
    <span aria-hidden className={cn('size-[9px] shrink-0 rounded-full',
      kind === 'ok' && 'bg-ok shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_18%,transparent)]',
      kind === 'off' && 'bg-[var(--unknown)]',
      kind === 'warn' && 'bg-warn shadow-[0_0_0_3px_color-mix(in_srgb,var(--warn)_18%,transparent)]',
      kind === 'bad' && 'bg-bad shadow-[0_0_0_3px_color-mix(in_srgb,var(--bad)_18%,transparent)]')} />
  )
}

export function StateBadge({ kind, children, className }: { kind: StateKind; children: ReactNode; className?: string }) {
  return (
    <Badge variant="outline" className={cn('max-w-[46%] truncate font-semibold',
      kind === 'ok' && 'border-ok/45 bg-ok/10 text-ok',
      kind === 'off' && 'text-faint',
      kind === 'warn' && 'border-warn/45 bg-warn/10 text-warn',
      kind === 'bad' && 'border-bad/45 bg-bad/10 text-bad', className)}>
      {children}
    </Badge>
  )
}

/** 空/错误/未登录状态框 */
export function StateBox({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <Card className="nav-card-surface items-center gap-2 px-6 py-10 text-center">
      {title && <p className="text-[15px] font-semibold">{title}</p>}
      {children}
    </Card>
  )
}

/** 横幅提示（shadcn Alert 基座） */
export function NoticeBanner({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Alert role="alert" className="mt-3 border-warn/40 bg-warn/[0.07]">
      <AlertTitle className="text-[13.5px] line-clamp-none">{title}</AlertTitle>
      {children && <AlertDescription className="w-full justify-items-stretch text-[13.5px] leading-relaxed">{children}</AlertDescription>}
    </Alert>
  )
}

export function Spinner() {
  return <UiSpinner aria-hidden className="size-3.5" />
}

/** 写操作/终端被服务端禁用时的开启提示：整段命令 + 一键复制（对齐 Vue OpsEnableHint） */
export function OpsEnableHint() {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(OPS_ENABLE_COMMAND)
      setCopied(true)
      toast('开启命令已复制')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setManual(true) // 剪贴板不可用：弹完整命令手动复制，不静默失败
    }
  }
  return (
    <div className="mt-1">
      <p>
        开启方法：在 GeekNav 部署机上整段粘贴执行下面这条命令（目录按实际部署路径）——
        它会把 <code>OPS_WRITE_ENABLED=true</code> 与 <code>OPS_TERMINAL_ENABLED=true</code>
        写进部署目录 <code>.env</code> 并重启容器，执行完刷新本页即可：
      </p>
      <div className="mt-2 flex flex-col items-start gap-2.5 sm:flex-row">
        <pre className="w-full min-w-0 flex-1 overflow-wrap-anywhere rounded-[10px] border border-border bg-[#0a0b0e] px-3 py-2.5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-[#d6d6de] select-text [overflow-wrap:anywhere]">
          {OPS_ENABLE_COMMAND}
        </pre>
        <Hint label="复制开启命令">
          <Button type="button" size="sm" variant="outline" onClick={copy}
            className="min-h-11 w-full shrink-0 sm:w-auto">
            {copied ? <Check /> : <Copy />}{copied ? '已复制 ✓' : '复制命令'}
          </Button>
        </Hint>
      </div>
      <Dialog open={manual} onOpenChange={setManual}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>手动复制开启命令</DialogTitle>
            <DialogDescription>剪贴板不可用，请长按/选中下面整段命令复制。</DialogDescription>
          </DialogHeader>
          <pre className="rounded-[10px] border border-border bg-[#0a0b0e] px-3 py-2.5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-[#d6d6de] select-all [overflow-wrap:anywhere]">
            {OPS_ENABLE_COMMAND}
          </pre>
          <DialogFooter>
            <Button onClick={() => setManual(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** 写操作二次确认（shadcn AlertDialog 基座：danger 红按钮、busy 防重复/防关闭） */
export function ConfirmDialog({ open, title, body, label, danger, busy, onClose, onConfirm, children }: {
  open: boolean; title: string; body: string; label: string; danger?: boolean; busy?: boolean
  onClose: () => void; onConfirm: () => void; children?: ReactNode
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <AlertDialogContent
        onEscapeKeyDown={(e) => { if (busy) e.preventDefault() }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="leading-relaxed">{body}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {busy && <p className="text-[13.5px] text-muted-foreground">正在执行，请勿重复点击或关闭页面…</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} onClick={onClose}>取消</AlertDialogCancel>
          <AlertDialogAction variant={danger ? 'destructive' : 'default'} disabled={busy}
            onClick={(e) => { e.preventDefault(); onConfirm() }}>
            {busy && <Spinner />}{label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export interface OpLogState { title: string; lines: string[]; running: boolean; ok: boolean | null }

/** 操作日志弹框：执行中转圈+实时日志，完成后保留可关（对齐 Vue opLog） */
export function OpLogDialog({ log, onClose }: { log: OpLogState | null; onClose: () => void }) {
  const boxRef = useRef<HTMLPreElement>(null)
  // docker logs 最新在底部：新行进来自动滚到底
  useEffect(() => {
    const el = boxRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log?.lines])
  return (
    <Dialog open={!!log} onOpenChange={(o) => { if (!o && log && !log.running) onClose() }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{log?.title}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2 text-[13.5px]">
          {log?.running && <Spinner />}
          <span>{log?.running ? '执行中，日志实时更新…' : log?.ok ? '执行完成' : '执行失败'}</span>
        </div>
        <pre ref={boxRef} className="max-h-[52dvh] overflow-auto rounded-xl border border-border bg-[#0a0b0e] px-3.5 py-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-[#d6d6de] [overflow-wrap:anywhere]">
          {log?.lines.join('\n') || '…'}
        </pre>
        <DialogFooter>
          <Button disabled={log?.running} onClick={onClose}>{log?.running ? '执行中…' : '关闭'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** 通用宽弹窗壳（日志/详情/终端/编辑/图表共用，shadcn Dialog 基座） */
export function OpsDialog({ title, onClose, children, footer, wide = true, noAnim = false, className }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean
  noAnim?: boolean; className?: string
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent
        {...(noAnim ? { transition: { duration: 0 }, exitTransition: { duration: 0 } } : {})}
        className={cn('max-h-[92dvh] overflow-y-auto', wide && 'sm:max-w-3xl', className)}>
        <DialogHeader>
          <DialogTitle className="pr-8 [overflow-wrap:anywhere]">{title}</DialogTitle>
        </DialogHeader>
        {children}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}
