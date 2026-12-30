'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import LiquidGlassLayer, { liquidLibEnabled } from './LiquidGlassLayer'
import { useSettingsStore } from '@/stores/settings'

/**
 * 玻璃面自动接入 liquid-glass-react。范围：搜索框（单独接入）、顶栏菜单
 * 气泡（单独接入）、弹框、设置面板、下拉、抽屉、Toast、Dock、分段控件，
 * 以及卡片弱版（首页文件夹卡/内容/Docker/监控/个人中心卡，用户要求加回）：
 * 卡片折射参数减半、无强色散（paramsFor），亮边/染色在 index.css 弱版层
 * 同步减弱，hover 才增强——有玻璃感但不密集。文件夹弹框内层磁贴
 * （.inner-tile）不挂，避免一个个小框框。
 * 扫描玻璃面选择器往内部注入折射背景层（portal），原手搓底色/模糊让位
 * （.has-liquid-lib-auto），亮边阴影保留。Safari/Firefox 不启用
 * （liquidLibEnabled 判定），自动保持手搓版，范围一致。
 * 弹层内嵌套的小面（弹框里的磁贴等）不叠第二层滤镜，避免双重折射发糊；
 * 离屏面由 LiquidGlassLayer 的 IntersectionObserver 卸载滤镜（可见区挂载）。
 */
const CARD_SELECTOR = ".nav-card-surface:not(.inner-tile),[data-slot='card']"
const SURFACE_SELECTOR = [
  CARD_SELECTOR,
  '.glass-panel',
  '.glass-edge',
  "[data-slot='dialog-content']",
  "[data-slot='alert-dialog-content']",
  "[data-slot='dropdown-menu-content']",
  "[data-slot='dropdown-menu-sub-content']",
  "[data-slot='popover-content']",
  "[data-slot='select-content']",
  "[data-slot='context-menu-content']",
  "[data-slot='context-menu-sub-content']",
  "[data-slot='sheet-content']",
  "[data-slot='tooltip-content']",
  '[data-sonner-toast].geek-toast',
  "[aria-label='书签视图']",
  '[data-login-card]',
  // 页脚不要玻璃（用户定），不注入
].join(',')

const OVERLAY_SELECTOR = [
  "[data-slot='dialog-content']",
  "[data-slot='alert-dialog-content']",
  "[data-slot='dropdown-menu-content']",
  "[data-slot='dropdown-menu-sub-content']",
  "[data-slot='popover-content']",
  "[data-slot='select-content']",
  "[data-slot='context-menu-content']",
  "[data-slot='context-menu-sub-content']",
  "[data-slot='sheet-content']",
].join(',')

interface Entry {
  el: HTMLElement
  host: HTMLDivElement
  radius: number
  displacement: number
  aberration: number
  blur: number
}

function paramsFor(el: HTMLElement, w: number, h: number) {
  // 卡片弱版：折射减半、无色散、模糊小，满屏卡也不抢眼/不糊字
  if (el.matches(CARD_SELECTOR)) return { displacement: 20, aberration: 0, blur: 0.04 }
  const min = Math.min(w, h)
  // 小面降折射：磁贴/分段/提示气泡折射太强会糊字
  if (min < 56) return { displacement: 22, aberration: 1, blur: 0.05 }
  if (min < 130) return { displacement: 36, aberration: 1, blur: 0.06 }
  if (el.matches(OVERLAY_SELECTOR)) return { displacement: 52, aberration: 2, blur: 0.45 }
  return { displacement: 44, aberration: 2, blur: 0.07 }
}

export default function GlassLibAuto() {
  const entriesRef = useRef(new Map<HTMLElement, Entry>())
  const [, setVersion] = useState(0)
  const glassOn = useSettingsStore((s) => s.liquidGlass)

  useEffect(() => {
    if (!liquidLibEnabled || !glassOn) {
      // 关玻璃：摘掉已注入折射层与标记类，全站回实底（index.css data-glass=off）
      for (const [el, entry] of entriesRef.current) {
        entry.host.remove()
        el.classList.remove('has-liquid-lib-auto', 'has-liquid-card')
      }
      entriesRef.current.clear()
      setVersion((v) => v + 1)
      return
    }
    const entries = entriesRef.current
    let raf = 0

    const syncHostHeight = (entry: Entry) => {
      // 滚动面（弹框/下拉/设置）：层高跟内容走，滚到底也有折射；
      // 非弹层不跟（分段控件 scrollHeight 被按钮热区撑高，会错位）
      const { el, host } = entry
      // 折射层 inset:0 与弹层外沿对齐（库版弹层已去 1px 边框，见 index.css
      // 多余滚动条修复），跟高时高度恰为 scrollHeight，不再多撑 1px 冒滚动条；
      // 1px 容差防亚像素取整误判可滚
      const scrollable = el.matches(OVERLAY_SELECTOR) && el.scrollHeight > el.clientHeight + 1
      host.style.height = scrollable ? `${el.scrollHeight}px` : ''
      host.style.bottom = scrollable ? 'auto' : ''
    }

    const scan = () => {
      raf = 0
      let changed = false
      // 清理已卸载的面
      for (const [el, entry] of entries) {
        if (!el.isConnected || el.classList.contains('folder-card-bare') || el.classList.contains('link-card-no-border')) { entries.delete(el); changed = true }
        else syncHostHeight(entry)
      }
      document.querySelectorAll<HTMLElement>(SURFACE_SELECTOR).forEach((el) => {
        if (entries.has(el) || el.dataset.liquidLib === 'off') return
        // 宽松/紧凑文件夹卡去外框（folder-card-bare），不挂折射层
        if (el.classList.contains('folder-card-bare') || el.classList.contains('link-card-no-border')) return
        // 弹层打开动画期不挂折射层：位移图生成与动画同帧是触发卡顿主因，
        // 等动画结束（~360ms）再挂，期间手搓玻璃底先顶着，挂载时淡入
        if (el.matches(OVERLAY_SELECTOR) && el.dataset.liquidReady !== '1') {
          if (el.dataset.liquidPending !== '1') {
            el.dataset.liquidPending = '1'
            window.setTimeout(() => {
              el.dataset.liquidReady = '1'
              delete el.dataset.liquidPending
              if (el.isConnected) scan()
            }, 360)
          }
          return
        }
        if (el.classList.contains('liquid-search') || el.tagName === 'HEADER') return
        // 登录框：玻璃只做内层卡一层，外层 DialogContent 不再套（双层框，用户截图）
        if (el.matches("[data-slot='dialog-content']") && el.querySelector('[data-login-card]')) return
        // 弹层内部嵌套面不叠滤镜（保留手搓亮边）；登录卡本身例外，它就是那一层
        const overlay = el.closest(OVERLAY_SELECTOR)
        if (overlay && overlay !== el && !el.hasAttribute('data-login-card')) return
        // 骨架屏不挂
        if (el.querySelector("[data-slot='skeleton']")) return
        const rect = el.getBoundingClientRect()
        if (rect.width < 24 || rect.height < 20) return // 隐藏/未展开，等下轮扫描
        const cs = getComputedStyle(el)
        if (cs.position === 'static') el.style.position = 'relative'
        const host = document.createElement('div')
        host.className = el.matches(OVERLAY_SELECTOR) ? 'liquid-lib-host liquid-host-fade' : 'liquid-lib-host'
        host.setAttribute('aria-hidden', 'true')
        el.appendChild(host)
        el.classList.add('has-liquid-lib-auto')
        if (el.matches(CARD_SELECTOR)) el.classList.add('has-liquid-card')
        const radius = parseFloat(cs.borderTopLeftRadius) || 0
        entries.set(el, { el, host, radius, ...paramsFor(el, rect.width, rect.height) })
        syncHostHeight(entries.get(el)!)
        changed = true
      })
      if (changed) setVersion((v) => v + 1)
    }
    // 微任务扫描：布局切换新卡挂载后、绘制前就注入玻璃层，避免一帧手搓底闪现发白
    const schedule = () => { if (!raf) raf = 1, queueMicrotask(scan) }

    scan()
    const mo = new MutationObserver(schedule)
    mo.observe(document.body, { childList: true, subtree: true })
    // 类名切换显隐（折叠展开等）不触发 childList，低频兜底扫描
    const timer = window.setInterval(scan, 1600)
    return () => {
      mo.disconnect()
      window.clearInterval(timer)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [glassOn])

  if (!liquidLibEnabled || !glassOn) return null
  return (
    <>
      {[...entriesRef.current.values()].map((e) =>
        createPortal(
          <LiquidGlassLayer
            cornerRadius={e.radius}
            displacementScale={e.displacement}
            aberrationIntensity={e.aberration}
            blurAmount={e.blur}
          />,
          e.host,
          // host 唯一标识：用元素上的自增标记
          (e.host.dataset.key ??= Math.random().toString(36).slice(2)),
        ),
      )}
    </>
  )
}
