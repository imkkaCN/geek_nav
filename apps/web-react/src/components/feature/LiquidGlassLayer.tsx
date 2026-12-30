'use client'
import { useLayoutEffect, useRef, useState } from 'react'
import LiquidGlass from 'liquid-glass-react'
import { useSettingsStore } from '@/stores/settings'

/**
 * liquid-glass-react 背景折射层（MIT）：塞进玻璃面内部作背景层，
 * 不动语义/布局/弹层。Safari/Firefox 位移折射不支持，自动降级手搓玻璃；
 * ?liquid=0 强制手搓版（对比用），?liquid=1 强制启用。
 * 性能优先：elasticity=0、pointer-events none，不做鼠标弹性动画；
 * 可见区外不挂滤镜（进 400px 预挂、离 1400px 卸载），卡片再多也只算屏内。
 */
export const liquidLibEnabled = (() => {
  if (typeof window === 'undefined') return false
  const q = new URLSearchParams(window.location.search).get('liquid')
  if (q === '0') return false
  if (q === '1') return true
  const ua = navigator.userAgent
  if (/CriOS|FxiOS|EdgiOS/.test(ua)) return false // iOS 浏览器全是 WebKit
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } })
    .userAgentData?.brands?.map((b) => b.brand) ?? []
  if (brands.length) return brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/.test(b))
  return /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\//.test(ua)
})()

export default function LiquidGlassLayer({ cornerRadius = 16, displacementScale = 56,
  blurAmount = 0.08, aberrationIntensity = 2 }: {
  cornerRadius?: number
  displacementScale?: number
  blurAmount?: number
  aberrationIntensity?: number
}) {
  const glassOn = useSettingsStore((s) => s.liquidGlass)
  const hostRef = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  const [sizeKey, setSizeKey] = useState(0)
  // 首帧同步判定可见性，避免顶栏/搜索闪一下手搓版；之后 IO 负责挂/卸
  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el || !liquidLibEnabled) return
    const r = el.getBoundingClientRect()
    if (r.bottom > -400 && r.top < window.innerHeight + 400 && r.right > 0 && r.left < window.innerWidth) {
      setMounted(true)
    }
    const mountIO = new IntersectionObserver(
      (es) => { if (es.some((e) => e.isIntersecting)) setMounted(true) },
      { rootMargin: '400px' })
    const unmountIO = new IntersectionObserver(
      (es) => { if (es.some((e) => !e.isIntersecting)) setMounted(false) },
      { rootMargin: '1400px' })
    mountIO.observe(el)
    unmountIO.observe(el)
    // 库按挂载时尺寸生成位移图、不跟随容器变化（字体加载/展开/旋转会错位），
    // 尺寸明显变化时防抖重挂
    let lastW = el.clientWidth
    let lastH = el.clientHeight
    let timer = 0
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (Math.abs(w - lastW) <= 2 && Math.abs(h - lastH) <= 2) return
      lastW = w
      lastH = h
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setSizeKey((k) => k + 1), 140)
    })
    ro.observe(el)
    return () => {
      mountIO.disconnect(); unmountIO.disconnect(); ro.disconnect()
      window.clearTimeout(timer)
    }
  }, [])

  if (!liquidLibEnabled || !glassOn) return null
  return (
    <div ref={hostRef} aria-hidden className="liquid-lib-layer"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {mounted && (
        <LiquidGlass
          key={sizeKey}
          cornerRadius={cornerRadius}
          displacementScale={displacementScale}
          blurAmount={blurAmount}
          saturation={140}
          aberrationIntensity={aberrationIntensity}
          elasticity={0}
          overLight={false} // 库 overLight 自带黑罩会发灰，浅色靠染色层调白
          padding="0"
          style={{
            // 库按居中定位设计（top/left 50% + translate(-50%,-50%)），
            // 传 inset:0 会让折射容器偏移半个身位、露出内层框（用户截图）
            position: 'absolute', top: '50%', left: '50%', width: '100%', height: '100%',
            pointerEvents: 'none',
          }}>
          <div aria-hidden style={{ width: '100%', height: '100%' }} />
        </LiquidGlass>
      )}
    </div>
  )
}
