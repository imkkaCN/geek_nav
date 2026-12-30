'use client'
// base: shadcn/ui + animate-ui motion

import * as React from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "@animate-ui/react/primitives/radix-ui"

import { Button } from "@/components/ui/button"
import { captureTrigger, getLastOutside } from "@/lib/focus-return"

function Dialog({
  open,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  // 受控弹窗关闭后焦点回触发元素（无 Trigger 时 Radix 默认落到 body）
  const prevOpen = React.useRef(open)
  React.useEffect(() => {
    if (prevOpen.current && !open) {
      const el = getLastOutside()
      setTimeout(() => {
        if (el?.isConnected && document.activeElement === document.body) el.focus()
      }, 80)
    }
    prevOpen.current = open
  }, [open])
  return <DialogPrimitive.Root data-slot="dialog" open={open} {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/55 backdrop-blur-[6px]",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeOnOutside = false,
  onPointerDownOutside,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  /** 例外：允许点击框外关闭（如文件夹浏览弹窗）；默认全站框外不关防误关 */
  closeOnOutside?: boolean
}) {
  // 关闭后焦点回触发元素（受控弹窗无 Trigger 时 Radix 默认落到 body）
  const triggerRef = React.useRef<HTMLElement | null>(captureTrigger())
  // animate-ui Content 可能不转发 onCloseAutoFocus，卸载时兜底恢复焦点
  React.useEffect(() => () => {
    const el = triggerRef.current || getLastOutside()
    const restore = () => {
      if (el?.isConnected && (document.activeElement === document.body
        || (document.activeElement as HTMLElement)?.closest?.('[data-slot="dialog-content"],[data-slot="sheet-content"]')))
        el.focus()
    }
    restore()
    setTimeout(restore, 60)
  }, [])
  // 全站弹窗：点击框外不关闭，防误关（编辑类尤其）；关闭走 ×/按钮/Esc/登录卡拖拽。closeOnOutside 例外
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] grid-cols-[minmax(0,1fr)] gap-4 overflow-x-hidden overflow-y-auto [&>*]:min-w-0 rounded-[22px] border bg-popover p-5 shadow-[var(--shadow),var(--inner-hl)] outline-none sm:max-w-lg max-md:top-auto max-md:bottom-0 max-md:max-h-[92dvh] max-md:w-full max-md:max-w-full max-md:translate-y-0 max-md:rounded-t-[22px] max-md:rounded-b-none max-md:border-b-0 max-md:pt-7",
          className
        )}
        {...props}
        onCloseAutoFocus={(e) => {
          if (triggerRef.current?.isConnected) {
            e.preventDefault()
            const el = triggerRef.current
            el.focus()
            // 退出动画/FocusScope 清理可能再把焦点打回 body，下一帧补一次
            requestAnimationFrame(() => { if (el.isConnected && document.activeElement === document.body) el.focus() })
          }
          onCloseAutoFocus?.(e)
        }}
        onPointerDownOutside={(e) => {
          // 右键菜单是 portal 到弹窗外的，点击菜单项不能把弹窗关掉（文件夹内右键操作）
          if ((e.target as HTMLElement).closest?.('[data-slot="context-menu-content"],[data-slot="context-menu-sub-content"]'))
            e.preventDefault()
          else if (!closeOnOutside) e.preventDefault()
          onPointerDownOutside?.(e)
        }}
      >
        <span aria-hidden className="absolute top-2 left-1/2 hidden h-1 w-10 -translate-x-1/2 rounded-full bg-border max-md:block" />
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-2.5 right-2.5 grid size-11 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-row flex-nowrap items-center justify-end gap-2 [&>button]:min-w-0 [&>button]:flex-1 sm:[&>button]:flex-none",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-[17px] leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-[13.5px] text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
