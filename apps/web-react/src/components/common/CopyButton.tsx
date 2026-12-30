'use client'
// base: shadcn/ui + animate-ui motion（Button/Dialog/Textarea 原语）
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Check } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { toast } from './toast'
import { textareaClass } from './form'
import { cn } from '@/lib/utils'

/**
 * 全站统一复制（对齐 Vue copy.ts + CopyButton + CopyFallbackModal）：
 * 1. 安全上下文优先 navigator.clipboard.writeText；
 * 2. http 非安全上下文（局域网 IP 访问）兜底 execCommand('copy')；
 * 3. 两条都失败 → 弹含完整文本的手动复制弹窗（自动全选），绝不静默失败。
 */
function execCommandCopy(text: string): boolean {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('aria-hidden', 'true')
  // 必须挂进当前弹窗内：挂 body 会被 Radix 焦点陷阱立刻抢回焦点，选区丢失、
  // execCommand 复制到空内容（http 访问添加服务器时复制没成功就是这个）。
  // 也不能 display:none/opacity:0/移出屏幕，部分浏览器对不可见选区拒绝复制。
  ta.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;padding:0;border:0;opacity:0.01;font-size:16px;'
  const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const host = prevFocus?.closest('[data-slot="dialog-content"],[data-slot="sheet-content"]')
    || document.querySelector('[data-slot="dialog-content"],[data-slot="sheet-content"]')
    || document.body
  host.appendChild(ta)
  try {
    ta.focus({ preventScroll: true })
    ta.select()
    ta.setSelectionRange(0, text.length)
    if (ta.selectionStart !== 0 || ta.selectionEnd !== text.length) return false
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    ta.remove()
    prevFocus?.focus({ preventScroll: true })
  }
}

export async function tryCopyText(text: string): Promise<boolean> {
  // 非安全上下文（http://IP:1080 等）先同步走 execCommand：还在点击手势内，
  // 且不依赖 clipboard 权限；安全上下文优先 clipboard，失败再兜底。
  if (!window.isSecureContext) {
    if (execCommandCopy(text)) return true
  }
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 权限被拒等：落到 execCommand 兜底
    }
  }
  return execCommandCopy(text)
}

/**
 * 复制反馈标签：原标签与「✓ 已复制」同格叠放（按钮宽度取两者较大者，
 * 切换不跳宽），上下翻滚淡入淡出。右键菜单等非按钮复制入口也复用。
 */
export function CopyFeedbackLabel({ copied, label, copiedLabel = '已复制' }: {
  copied: boolean
  label: string
  copiedLabel?: string
}) {
  const reduceMotion = useReducedMotion()
  const done = copiedLabel.replace(/[✓✔]\s*/g, '').trim() || '已复制'
  const transition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const }
  return (
    <span className="relative grid" aria-live="polite">
      <motion.span
        aria-hidden={copied}
        className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        initial={false}
        animate={copied
          ? { opacity: 0, y: reduceMotion ? 0 : -7, scale: reduceMotion ? 1 : 0.92 }
          : { opacity: 1, y: 0, scale: 1 }}
        transition={transition}
      >
        {label}
      </motion.span>
      <motion.span
        aria-hidden={!copied}
        className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        initial={false}
        animate={copied
          ? { opacity: 1, y: 0, scale: 1 }
          : { opacity: 0, y: reduceMotion ? 0 : 7, scale: reduceMotion ? 1 : 0.92 }}
        transition={transition}
      >
        <Check className="size-4 shrink-0" aria-hidden />
        {done}
      </motion.span>
    </span>
  )
}

export interface CopyButtonProps extends Omit<ComponentProps<typeof Button>, 'onClick'> {
  /** 直接给文本；点击时才生成/校验（如按主机生成脚本）用 getText，返回 null 表示已自行提示 */
  text?: string
  getText?: () => string | null
  label?: string
  copiedLabel?: string
  /** @deprecated 成功反馈已改为按钮内动画，不再弹 Toast；保留兼容旧调用 */
  okMsg?: string
  /** 手动复制弹窗标题，传内容名更清楚，如「复制一键脚本」 */
  fallbackTitle?: string
  onCopied?: () => void
}

export function CopyButton({
  text, getText, label = '复制', copiedLabel, okMsg: _okMsg,
  fallbackTitle = '复制失败，请手动复制', onCopied, ...buttonProps
}: CopyButtonProps) {
  void _okMsg
  const [copied, setCopied] = useState(false)
  const [fallback, setFallback] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const areaRef = useRef<HTMLTextAreaElement | null>(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

  function selectAll() {
    const ta = areaRef.current
    if (!ta) return
    ta.focus({ preventScroll: true })
    ta.select()
    ta.setSelectionRange(0, ta.value.length)
  }
  useEffect(() => {
    if (fallback != null) requestAnimationFrame(selectAll)
  }, [fallback])

  function showCopied() {
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1500)
    onCopied?.()
  }
  async function onClick() {
    const value = getText ? getText() : text
    if (value == null) return
    if (!value) { toast('没有可复制的内容', 'error'); return }
    if (await tryCopyText(value)) {
      showCopied()
    } else {
      setFallback(value)
    }
  }
  async function retry() {
    if (fallback != null && await tryCopyText(fallback)) {
      setFallback(null)
      showCopied()
    } else {
      selectAll()
      toast('还是没能自动复制，文本已全选，请按键盘复制', 'error')
    }
  }

  return (
    <>
      <Button type="button" onClick={onClick} {...buttonProps}>
        <CopyFeedbackLabel copied={copied} label={label} copiedLabel={copiedLabel} />
      </Button>
      <Dialog open={fallback != null} onOpenChange={(o) => { if (!o) setFallback(null) }}>
        <DialogContent className="z-[80] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{fallbackTitle}</DialogTitle>
            <DialogDescription className="text-[13.5px] leading-relaxed">
              浏览器没允许自动复制（用 http 地址访问时常见）。下面是<strong className="text-foreground">完整内容</strong>，
              已经自动全选：直接按{' '}
              <kbd className="rounded-md border border-border-strong bg-surface-2 px-1.5 py-px font-mono text-[12.5px] text-foreground">
                {isMac ? '⌘C' : 'Ctrl+C'}
              </kbd>{' '}
              复制；手机上长按文本选「复制」。
            </DialogDescription>
          </DialogHeader>
          <Textarea ref={areaRef} readOnly spellCheck={false} aria-label="待复制的完整文本"
            rows={Math.min(14, Math.max(4, (fallback || '').split('\n').length + 1))}
            value={fallback || ''} onFocus={selectAll}
            className={cn(textareaClass, 'font-mono text-[12.5px] whitespace-pre')} />
          <p className="text-[12.5px] text-faint">
            共 {(fallback || '').length} 个字符，复制时请整段一起，不要漏掉首尾。
          </p>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={selectAll}>全选文本</Button>
            <Button variant="outline" size="sm" onClick={retry}>再次尝试复制</Button>
            <span className="flex-1" />
            <Button size="sm" onClick={() => setFallback(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
