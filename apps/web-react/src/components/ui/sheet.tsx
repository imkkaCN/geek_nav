// base: shadcn/ui + animate-ui motion
import * as React from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import { Dialog as SheetPrimitive } from "@animate-ui/react/primitives/radix-ui"
import { captureTrigger, getLastOutside } from "@/lib/focus-return"

function Sheet({ open, ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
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
  return <SheetPrimitive.Root data-slot="sheet" open={open} {...props} />
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

// 遮罩与抽屉同一时长同步进出，避免先后两个动作
const SHEET_ENTER = { duration: 0.34, ease: [0.215, 0.61, 0.355, 1] as const }
const SHEET_EXIT = { duration: 0.24, ease: [0.4, 0, 1, 1] as const }

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      transition={SHEET_ENTER}
      exitTransition={SHEET_EXIT}
      className={cn(
        "fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
}) {
  // 关闭后焦点回触发元素（受控抽屉无 Trigger 时默认落到 body）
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
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        transition={SHEET_ENTER}
        exitTransition={SHEET_EXIT}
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
        className={cn(
          // 不要加 duration-*：CSS transition 会对 motion 的逐帧 transform 二次拖尾（动两次）
          "fixed z-50 flex flex-col gap-4 overflow-x-hidden bg-background shadow-lg [&>*]:min-w-0",
          side === "right" &&
            "inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
          side === "left" &&
            "inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
          side === "top" &&
            "inset-x-0 top-0 h-auto border-b",
          side === "bottom" &&
            "inset-x-0 bottom-0 h-auto border-t",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close className="absolute top-1.5 right-1.5 grid size-11 cursor-pointer place-items-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-secondary">
            <XIcon className="size-4" />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-[13.5px] text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
