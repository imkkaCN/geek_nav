'use client'
import { useEffect, useState } from 'react'
import LiquidGlass from 'liquid-glass-react'

/**
 * liquid-glass-react 试用层（MIT）：只给搜索框+顶栏做背景折射层，
 * 不动语义/布局/弹层。Safari/Firefox 位移折射不支持，自动降级手搓玻璃；
 * ?liquid=0 强制手搓版（对比用），?liquid=1 强制启用。
 * 性能优先：elasticity=0、pointer-events none，不做鼠标弹性动画。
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

export default function LiquidGlassLayer({ cornerRadius = 16, displacementScale = 56 }: {
  cornerRadius?: number
  displacementScale?: number
}) {
  const [overLight, setOverLight] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light')
  useEffect(() => {
    const el = document.documentElement
    const sync = () => setOverLight(el.dataset.theme === 'light')
    sync()
    const mo = new MutationObserver(sync)
    mo.observe(el, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  if (!liquidLibEnabled) return null
  return (
    <LiquidGlass
      className="liquid-lib-layer"
      cornerRadius={cornerRadius}
      displacementScale={displacementScale}
      blurAmount={0.08}
      saturation={140}
      aberrationIntensity={2}
      elasticity={0}
      overLight={overLight}
      padding="0"
      style={{
        position: 'absolute', inset: 0, width: '100%', height: '100%',
        pointerEvents: 'none',
      }}>
      <div aria-hidden style={{ width: '100%', height: '100%' }} />
    </LiquidGlass>
  )
}
