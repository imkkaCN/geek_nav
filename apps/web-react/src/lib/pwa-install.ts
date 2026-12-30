import { useSyncExternalStore } from 'react'

/**
 * PWA 安装入口状态：不自动弹框，只在设置里出现「安装应用」一行。
 * Chromium：beforeinstallprompt 捕获后点行触发系统安装框。
 * iOS Safari：无安装事件，点行展开「分享 → 添加到主屏幕」图文步骤，可关闭记住。
 * 已安装（standalone 打开）或已装过：入口消失。
 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

import { appBase } from './base-path'

const DISMISS_KEY = 'geeknav-pwa-guide-dismissed'

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installed = false
let dismissed = false
try { dismissed = localStorage.getItem(DISMISS_KEY) === '1' } catch { /* 隐私模式忽略 */ }

const listeners = new Set<() => void>()
function emit() { listeners.forEach((fn) => fn()) }

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as { standalone?: boolean }).standalone === true
}

/** iOS/iPadOS Safari（第三方浏览器无添加到主屏幕的完整能力，不引导） */
export function isIosSafari(): boolean {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) // iPadOS 桌面 UA
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
}

let listening = false
function ensureListening() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // 拦下浏览器自动弹条，改由设置入口触发，不打扰
    deferredPrompt = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferredPrompt = null
    emit()
  })
}
ensureListening()

export interface PwaInstallState {
  /** Chromium 可一键安装 */
  canInstall: boolean
  /** iOS Safari 需手动引导 */
  showIosGuide: boolean
}

function snapshot(): PwaInstallState {
  if (installed || isStandalone()) return { canInstall: false, showIosGuide: false }
  return {
    canInstall: deferredPrompt !== null,
    showIosGuide: deferredPrompt === null && !dismissed && isIosSafari(),
  }
}

let cached: PwaInstallState | null = null
function getSnapshot(): PwaInstallState {
  const next = snapshot()
  if (!cached || cached.canInstall !== next.canInstall || cached.showIosGuide !== next.showIosGuide) cached = next
  return cached
}

export function usePwaInstall(): PwaInstallState {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    getSnapshot,
    () => ({ canInstall: false, showIosGuide: false }),
  )
}

/** 触发系统安装框；返回用户是否接受 */
export async function promptInstall(): Promise<boolean> {
  if (!deferredPrompt) return false
  const prompt = deferredPrompt
  deferredPrompt = null
  emit()
  await prompt.prompt()
  const choice = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
  if (choice.outcome === 'accepted') installed = true
  emit()
  return choice.outcome === 'accepted'
}

/** iOS 引导「不再提示」：记住后设置入口消失 */
export function dismissIosGuide() {
  dismissed = true
  try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* 忽略 */ }
  emit()
}

/** 注册 Service Worker（仅生产构建；失败静默，不影响正常使用） */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const register = () => { navigator.serviceWorker.register(`${appBase()}/sw.js`).catch(() => undefined) }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
