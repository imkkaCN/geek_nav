'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import LiquidGlassLayer from '@/components/feature/LiquidGlassLayer'

export interface BubbleMenuItem {
  id: string
  label: string
  /** 手机横条上的短标签（不传用 label） */
  shortLabel?: string
  icon: ComponentType<{ className?: string }>
  /** 子项（管理员子菜单）：桌面缩进，手机横条里小一号+弱化+分隔线 */
  indent?: boolean
  /** 第一个子项：手机横条里在其前加竖分隔线，显出层级分组 */
  groupStart?: boolean
  /** 展开/收起开关项（如「管理员」）：带箭头，点按/拖到松手都走 onPick 由父级切换 */
  toggle?: boolean
  expanded?: boolean
}

/**
 * 气泡菜单：桌面纵向列表，手机（max-md）顶部横向滚动条。
 * - 手机端简单点击 + 正常横向滚动，无按压拖动气泡（2026-12-30 用户定版），
 *   选中态直接黑底白字（深色反之）落在按钮本身；
 * - 桌面鼠标按住拖动气泡（放大液态玻璃、跟手、最近项翻色放大），松手吸附；
 * - 手机横条当前项自动滚到中间，管理员展开时滚到开关处露出子项。
 */
export default function BubbleMenu({ items, active, onPick, ariaLabel, fallbackId, mobileStack, pillId }: {
  items: BubbleMenuItem[]
  active: string
  onPick: (id: string) => void
  ariaLabel: string
  /** active 不在 items 里时气泡落点（如管理员子菜单收起时落在「管理员」开关行） */
  fallbackId?: string
  /** 手机横条图标在上、短标签在下（AI 接入） */
  mobileStack?: boolean
  pillId: string
}) {
  const navRef = useRef<HTMLElement>(null)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [drag, setDrag] = useState<{ pos: number; nearest: string; axis: 'x' | 'y' } | null>(null)
  const pressRef = useRef<{
    id: number; startX: number; startY: number; lastX: number; lastY: number
    axis: 'x' | 'y'; activated: boolean; moved: boolean; timer: number
  } | null>(null)
  const suppressClick = useRef(false)
  const reduce = useState(() => typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches)[0]
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined'
    && window.matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)')
    const on = () => { setIsMobile(mq.matches); setDrag(null); pressRef.current = null }
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const ids = items.map((m) => m.id)

  const geom = useCallback((el: HTMLElement | null | undefined) => el
    ? {
        x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight,
        cx: el.offsetLeft + el.offsetWidth / 2, cy: el.offsetTop + el.offsetHeight / 2,
      }
    : null, [])
  const syncPill = useCallback(() => {
    const el = itemRefs.current.get(ids.includes(active) ? active : (fallbackId ?? active))
    const g = geom(el)
    if (g) setPill(g)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, fallbackId, items.length, geom])
  useLayoutEffect(syncPill, [syncPill])
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const ro = new ResizeObserver(syncPill)
    ro.observe(nav)
    itemRefs.current.forEach((el) => ro.observe(el))
    let live = true
    document.fonts?.ready.then(() => { if (live) syncPill() })
    return () => { live = false; ro.disconnect() }
  }, [syncPill])

  // 手机横条：当前项滚到中间（拖动中不抢）
  const firstCenter = useRef(true)
  const prevActive = useRef(active)
  useEffect(() => {
    // 仅 active 变化（或首帧）时居中：管理员展开等 items 变化不抢滚动位置
    const changed = prevActive.current !== active
    prevActive.current = active
    if (!changed && !firstCenter.current) return
    const nav = navRef.current
    const el = itemRefs.current.get(ids.includes(active) ? active : (fallbackId ?? active))
    if (!nav || !el || pressRef.current?.activated) return
    if (!window.matchMedia('(max-width: 767px)').matches) return
    if (nav.scrollWidth <= nav.clientWidth) return
    const left = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2
    nav.scrollTo({ left, behavior: firstCenter.current || reduce ? 'auto' : 'smooth' })
    firstCenter.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, fallbackId, items.length, reduce])

  // 手机端管理员展开：把开关滚到横条左侧，子项紧跟其后露出来（点不开看不见的修复）
  const toggleExpanded = items.find((m) => m.toggle)?.expanded
  const prevExpanded = useRef(toggleExpanded)
  useEffect(() => {
    const was = prevExpanded.current
    prevExpanded.current = toggleExpanded
    if (!toggleExpanded || was) return
    const nav = navRef.current
    const toggle = items.find((m) => m.toggle)
    const el = toggle ? itemRefs.current.get(toggle.id) : null
    if (!nav || !el || !window.matchMedia('(max-width: 767px)').matches) return
    nav.scrollTo({ left: Math.max(0, el.offsetLeft - 8), behavior: reduce ? 'auto' : 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toggleExpanded, items.length, reduce])

  // 长按进入拖动后阻止原生滚动跟手（pointer 事件本身拦不住 touch 滚动）
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const onTouchMove = (e: TouchEvent) => {
      if (pressRef.current?.activated) e.preventDefault()
    }
    nav.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => nav.removeEventListener('touchmove', onTouchMove)
  }, [])

  const nearestAt = useCallback((clientX: number, clientY: number, axis: 'x' | 'y') => {
    const nav = navRef.current!
    const rect = nav.getBoundingClientRect()
    const p = axis === 'x' ? clientX - rect.left + nav.scrollLeft : clientY - rect.top + nav.scrollTop
    let best = ids[0], bestD = Infinity, first = p, last = p
    ids.forEach((id, i) => {
      const g = geom(itemRefs.current.get(id))
      if (!g) return
      const c = axis === 'x' ? g.cx : g.cy
      if (i === 0) first = c
      last = c
      const d = Math.abs(c - p)
      if (d < bestD) { bestD = d; best = id }
    })
    return { id: best, pos: Math.min(Math.max(p, first), last) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, geom])

  const activate = useCallback(() => {
    const d = pressRef.current
    if (!d || d.activated) return
    d.activated = true
    try { navRef.current?.setPointerCapture(d.id) } catch { /* 已释放 */ }
    navigator.vibrate?.(8)
    const n = nearestAt(d.lastX, d.lastY, d.axis)
    setDrag({ pos: n.pos, nearest: n.id, axis: d.axis })
  }, [nearestAt])

  const onPointerDown = (e: React.PointerEvent) => {
    // 手机端不劫持指针：简单点击 + 原生横向滚动
    if (isMobile || e.pointerType !== 'mouse' || e.button !== 0) return
    if (!(e.target as HTMLElement).closest('[data-bubble-menu-item]')) return
    pressRef.current = {
      id: e.pointerId, startX: e.clientX, startY: e.clientY,
      lastX: e.clientX, lastY: e.clientY, axis: 'y',
      activated: false, moved: false, timer: 0,
    }
    activate()
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = pressRef.current
    if (!d || e.pointerId !== d.id) return
    d.lastX = e.clientX; d.lastY = e.clientY
    if (!d.activated) {
      // 长按未触发先滑动：取消长按，交回原生滚动（横条/页面都滑得动）
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 8) {
        window.clearTimeout(d.timer)
        pressRef.current = null
      }
      return
    }
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 3) d.moved = true
    const n = nearestAt(e.clientX, e.clientY, d.axis)
    setDrag({ pos: n.pos, nearest: n.id, axis: d.axis })
  }
  const endPress = (e: React.PointerEvent, commit: boolean) => {
    const d = pressRef.current
    if (!d || e.pointerId !== d.id) return
    window.clearTimeout(d.timer)
    pressRef.current = null
    if (!d.activated) return // 普通点按：click 照常
    const { id } = nearestAt(e.clientX, e.clientY, d.axis)
    setDrag(null)
    suppressClick.current = true
    if (!commit) return
    const g = geom(itemRefs.current.get(id))
    if (g && !items.find((m) => m.id === id)?.toggle) setPill(g) // 先吸附，active 变化后校准
    onPick(id)
  }
  const dragGeom = drag ? geom(itemRefs.current.get(drag.nearest)) : null

  const itemClass = (m: BubbleMenuItem) => cn(
    'relative z-[1] flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] whitespace-nowrap transition-[color,background-color,transform,border-color] duration-200',
    m.indent && 'pl-9 text-muted-foreground max-md:pl-2.5 max-md:text-[12.5px]',
    drag
      ? drag.nearest === m.id
        ? 'scale-[1.04] bg-transparent font-semibold text-foreground'
        : 'bg-transparent text-muted-foreground'
      : active === m.id
        // 手机无气泡，选中底直接落在按钮上；桌面靠 pill，pill 未量到时兜底
        ? cn('font-semibold text-primary-foreground max-md:border-transparent max-md:bg-foreground max-md:text-background', !pill && 'bg-primary')
        : cn('hover:bg-surface-2', m.indent && 'hover:text-foreground'),
    // 手机横条芯片（紧凑）：边框+卡片底，选中黑底白字
    'max-md:gap-1.5 max-md:border max-md:border-border max-md:px-2.5 max-md:py-1.5 max-md:text-[13px]',
    active !== m.id && 'max-md:bg-card',
    mobileStack && 'max-md:flex-col max-md:gap-0.5 max-md:px-2.5 max-md:py-1.5 max-md:text-[11px] max-md:leading-none',
  )

  return (
    <nav ref={navRef} aria-label={ariaLabel} data-bubble-menu={pillId}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => endPress(e, true)} onPointerCancel={(e) => endPress(e, false)}
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={(e) => { if (!isMobile) e.preventDefault() }}
      onClickCapture={(e) => {
        if (suppressClick.current && e.isTrusted) { suppressClick.current = false; e.preventDefault(); e.stopPropagation() }
      }}
      style={{ touchAction: 'pan-x pan-y', WebkitTouchCallout: 'none' }}
      className="relative flex flex-col gap-0.5 select-none max-md:flex-row max-md:items-center max-md:gap-1.5 max-md:overflow-x-auto max-md:overflow-y-hidden max-md:px-0.5 max-md:py-1.5 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
      {!isMobile && pill && (
        <span aria-hidden data-nav-pill={pillId} data-dragging={drag ? '' : undefined}
          className="pointer-events-none absolute top-0 left-0 z-0 rounded-[14px]"
          style={{
            transform: `translate3d(${drag && dragGeom ? (drag.axis === 'x' ? drag.pos - dragGeom.w / 2 : dragGeom.x) : pill.x}px, ${drag && dragGeom ? (drag.axis === 'y' ? drag.pos - dragGeom.h / 2 : dragGeom.y) : pill.y}px, 0) scale(${drag && !reduce ? (drag.axis === 'x' ? '1.06, 1.18' : '1.04, 1.2') : '1, 1'})`,
            width: dragGeom ? dragGeom.w : pill.w,
            height: dragGeom ? dragGeom.h : pill.h,
            willChange: 'transform',
            backfaceVisibility: 'hidden',
            // 松手后阴影/底色瞬时切换、只过渡位移（同顶栏，防 Safari 残影）
            transition: reduce ? 'none'
              : drag ? 'width .18s ease-out, height .18s ease-out, transform .12s ease-out, border-radius .18s ease-out'
              : 'transform .35s cubic-bezier(.22,1.25,.36,1), width .35s cubic-bezier(.22,1.25,.36,1), height .35s cubic-bezier(.22,1.25,.36,1)',
            backgroundColor: drag ? 'rgba(165,165,178,.26)' : 'var(--foreground)',
            boxShadow: drag
              ? 'inset 0 1px 0 rgba(255,255,255,.35), inset 1px 0 0 rgba(255,255,255,.12), inset -1px 0 0 rgba(255,255,255,.12), inset 0 -1px 0 rgba(0,0,0,.22), inset 2px 0 1px -1px rgba(255,96,96,.14), inset -2px 0 1px -1px rgba(96,220,255,.14), 0 12px 30px rgba(0,0,0,.32)'
              : 'none',
            backdropFilter: drag ? 'blur(6px) saturate(150%)' : undefined,
            WebkitBackdropFilter: drag ? 'blur(6px) saturate(150%)' : undefined,
          }}>
          {drag && (
            <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[14px]">
              <LiquidGlassLayer cornerRadius={14} displacementScale={26} aberrationIntensity={1} blurAmount={0.04} />
            </span>
          )}
        </span>
      )}
      {items.map((m) => (
        <span key={m.id} className="contents">
          {m.groupStart && (
            <span aria-hidden className="mx-0.5 hidden h-6 w-px shrink-0 bg-border max-md:block" />
          )}
          <button type="button" data-bubble-menu-item={m.id}
            ref={(el) => { if (el) itemRefs.current.set(m.id, el); else itemRefs.current.delete(m.id) }}
            aria-current={active === m.id ? 'page' : undefined}
            aria-expanded={m.toggle ? m.expanded : undefined}
            aria-label={mobileStack ? m.label : undefined}
            onClick={() => onPick(m.id)} className={itemClass(m)}>
            <m.icon className={cn('size-4 shrink-0 max-md:size-3.5', mobileStack && 'max-md:size-[18px]')} />
            {mobileStack ? (
              <>
                <span className="max-md:hidden">{m.label}</span>
                <span className="hidden max-md:block">{m.shortLabel ?? m.label}</span>
              </>
            ) : m.label}
            {m.toggle && (
              <ChevronUp className={cn('ml-auto size-4 shrink-0 transition-transform max-md:ml-0.5', !m.expanded && 'rotate-180')} />
            )}
          </button>
        </span>
      ))}
    </nav>
  )
}
