import { create } from 'zustand'

/**
 * 全屏过渡遮罩状态：登录跳 IdP / 退出跳 IdP 注销等整页跳转前先淡入
 * 一层与应用背景同色的遮罩，盖住中间态（登录卡闪现、退出后未登录
 * 界面闪现），跳转在遮罩下完成；快跳转只看到背景色平滑切换，
 * 慢跳转才延迟浮现 logo+spinner（见 AuthTransition）。
 */
export type TransitionPhase = 'hidden' | 'in' | 'out'

interface TransitionState {
  phase: TransitionPhase
  label: string
  show: (label: string) => void
  hide: () => void
  /** bfcache 返回等场景：立即消失，不播淡出 */
  reset: () => void
}

let outTimer: number | undefined

export const useTransitionStore = create<TransitionState>((set, get) => ({
  phase: 'hidden',
  label: '',
  show: (label) => {
    window.clearTimeout(outTimer)
    set({ phase: 'in', label })
  },
  hide: () => {
    if (get().phase !== 'in') return
    set({ phase: 'out' })
    window.clearTimeout(outTimer)
    outTimer = window.setTimeout(() => set({ phase: 'hidden', label: '' }), 220)
  },
  reset: () => {
    window.clearTimeout(outTimer)
    set({ phase: 'hidden', label: '' })
  },
}))

export const showAuthTransition = (label: string) => useTransitionStore.getState().show(label)
export const hideAuthTransition = () => useTransitionStore.getState().hide()
