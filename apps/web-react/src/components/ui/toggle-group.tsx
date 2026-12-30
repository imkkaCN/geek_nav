'use client'
// base: shadcn/ui + animate-ui motion
import * as React from "react"
import { type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { ToggleGroup as ToggleGroupPrimitive } from "@animate-ui/react/primitives/radix-ui"

import { toggleVariants } from "@/components/ui/toggle"

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & { spacing?: number }
>({
  size: "default",
  variant: "default",
  spacing: 0,
})

/**
 * 分段控件液态玻璃拖动（用户定）：按住滑块可拖，拖动时滑块放大（放大镜感），
 * 松手吸附到最近选项；点按照常切换，键盘走 Radix 原生。
 * 滑块自绘（transform/width 过渡），选项底色让位给滑块（.drag-seg 样式）。
 */
function ToggleGroup({
  className,
  variant,
  size,
  spacing = 0,
  children,
  value,
  onValueChange,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  VariantProps<typeof toggleVariants> & {
    spacing?: number
  }) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const [pill, setPill] = React.useState<{ x: number; y: number; w: number; h: number; r: number } | null>(null)
  const [drag, setDrag] = React.useState<{ cx: number; nearest: number } | null>(null)
  const dragRef = React.useRef<{ id: number; startX: number; moved: boolean } | null>(null)
  const suppressClick = React.useRef(false)
  const reduce = React.useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  const items = React.useCallback(() =>
    [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-slot="toggle-group-item"]') ?? [])], [])
  // 布局坐标测量：弹层展开动画带 scale 时 getBoundingClientRect 是缩放后坐标，
  // 直接用会让滑块偏左变窄（越靠右偏越多）。除以祖先缩放比还原布局坐标；
  // 再减边框宽——滑块 absolute 的原点是 root 的 padding 边，不是 border 外沿。
  const geom = React.useCallback((el: HTMLElement) => {
    const root = rootRef.current!
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 6
    // offset* 是布局坐标：不受祖先 scale（弹层展开动画）和自身 scale（拖动放大）影响，
    // 原点正是滑块 absolute 的 padding 边。offsetParent 非 root 时退回 rect/缩放比。
    if (el.offsetParent === root) {
      return {
        x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight,
        r: radius, cx: el.offsetLeft + el.offsetWidth / 2,
      }
    }
    const rr = root.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const sx = root.offsetWidth ? rr.width / root.offsetWidth : 1
    const sy = root.offsetHeight ? rr.height / root.offsetHeight : 1
    const x = (r.left - rr.left) / sx - root.clientLeft
    const w = r.width / sx
    return {
      x, y: (r.top - rr.top) / sy - root.clientTop, w, h: r.height / sy,
      r: radius, cx: x + w / 2,
    }
  }, [])
  const syncPill = React.useCallback(() => {
    const on = items().find((el) => el.dataset.state === 'on')
    if (on) setPill(geom(on))
  }, [items, geom])

  // 选中变化/尺寸变化时滑块跟随（点击、键盘、窗口缩放、字体加载）
  React.useLayoutEffect(syncPill, [syncPill, value, children])
  React.useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const ro = new ResizeObserver(syncPill)
    ro.observe(root)
    items().forEach((el) => ro.observe(el)) // 单项变宽（字体/语言）而 root 不变时也重测
    let live = true
    document.fonts?.ready.then(() => { if (live) syncPill() }) // 字体加载后字宽变化重测
    return () => { live = false; ro.disconnect() }
  }, [syncPill, items, children])

  const nearestAt = (clientX: number) => {
    const root = rootRef.current!
    const rr = root.getBoundingClientRect()
    const sx = root.offsetWidth ? rr.width / root.offsetWidth : 1
    const x = (clientX - rr.left) / sx - root.clientLeft // 与 geom 同一布局坐标系
    let best = 0, bestD = Infinity
    items().forEach((el, i) => {
      const d = Math.abs(geom(el).cx - x)
      if (d < bestD) { bestD = d; best = i }
    })
    return { index: best, x }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!(e.target as HTMLElement).closest('[data-slot="toggle-group-item"]')) return
    dragRef.current = { id: e.pointerId, startX: e.clientX, moved: false }
    rootRef.current?.setPointerCapture(e.pointerId)
    const { index, x } = nearestAt(e.clientX)
    const els = items()
    const first = geom(els[0]), last = geom(els[els.length - 1])
    setDrag({ cx: Math.min(Math.max(x, first.cx), last.cx), nearest: index })
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.id) return
    if (Math.abs(e.clientX - d.startX) > 3) d.moved = true
    const { index, x } = nearestAt(e.clientX)
    const els = items()
    const first = geom(els[0]), last = geom(els[els.length - 1])
    setDrag({ cx: Math.min(Math.max(x, first.cx), last.cx), nearest: index })
  }
  const endDrag = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.id) return
    dragRef.current = null
    const { index } = nearestAt(e.clientX)
    const target = items()[index]
    setDrag(null)
    if (target) {
      setPill(geom(target)) // 先吸附，值变化后 layout effect 再校准
      if (target.dataset.state !== 'on') {
        suppressClick.current = true
        target.click()
      } else if (d.moved) {
        suppressClick.current = true // 拖回原位别触发点击取消选中
      }
    }
  }

  // 拖动时最近选项文字翻色（滑块底色已移到它下面）
  React.useEffect(() => {
    items().forEach((el, i) => {
      if (drag && i === drag.nearest) el.dataset.dragNearest = ''
      else delete el.dataset.dragNearest
    })
  }, [drag, items])

  // 拖动态：滑块中心跟手、宽高取最近选项、放大 1.16
  const dragGeom = drag ? geom(items()[drag.nearest]) : null
  const pillStyle: React.CSSProperties | undefined = pill ? {
    transform: `translate(${drag && dragGeom ? drag.cx - dragGeom.w / 2 : pill.x}px, ${pill.y}px) scale(${drag && !reduce ? '1.12, 1.3' : '1, 1'})`,
    width: dragGeom ? dragGeom.w : pill.w,
    height: pill.h,
    borderRadius: drag ? pill.r + 7 : pill.r,
    transition: reduce ? 'none'
      : drag ? 'width .18s ease-out, border-radius .18s ease-out'
      : 'transform .32s cubic-bezier(.22,1.25,.36,1), width .32s cubic-bezier(.22,1.25,.36,1)',
  } : undefined

  return (
    <ToggleGroupPrimitive.Root
      ref={rootRef}
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      data-dragging={drag ? '' : undefined}
      value={value as never}
      onValueChange={onValueChange as never}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClickCapture={(e) => {
        if (suppressClick.current && e.isTrusted) { suppressClick.current = false; e.preventDefault(); e.stopPropagation() }
      }}
      style={{ "--gap": spacing } as React.CSSProperties}
      className={cn(
        "drag-seg group/toggle-group relative flex w-fit touch-pan-y items-center gap-[calc(var(--spacing)*var(--gap))] rounded-md select-none data-[spacing=0]:shadow-none",
        className
      )}
      {...props}
    >
      {pill && (
        <span aria-hidden data-seg-pill className="pointer-events-none absolute top-0 left-0 z-0 bg-foreground"
          style={{ ...pillStyle,
            backgroundColor: drag ? 'rgba(165,165,178,.30)' : undefined,
            backdropFilter: drag ? 'blur(6px) saturate(150%)' : undefined,
            WebkitBackdropFilter: drag ? 'blur(6px) saturate(150%)' : undefined,
            boxShadow: drag ? 'inset 0 1px 0 rgba(255,255,255,.35), inset 1px 0 0 rgba(255,255,255,.12), inset -1px 0 0 rgba(255,255,255,.12), inset 0 -1px 0 rgba(0,0,0,.22), 0 12px 30px rgba(0,0,0,.32)' : undefined }} />
      )}
      <ToggleGroupContext.Provider value={{ variant, size, spacing }}>
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext)

  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      data-spacing={context.spacing}
      className={cn(
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        "min-w-0 flex-1 shrink-0 rounded-md shadow-none focus:z-10 focus-visible:z-10 data-[spacing=0]:border-l-0 data-[spacing=0]:first:border-l",
        className
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  )
}

export { ToggleGroup, ToggleGroupItem }
