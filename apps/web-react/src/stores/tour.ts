import { create } from 'zustand'
import { useAuthStore } from '@/stores/auth'

/** 首次打开全站功能引导：欢迎卡 -> 跨页聚光灯步骤；引导期间 demo=true，
 *  未登录/无数据的页面据此渲染前端演示数据（不写后端、不落业务数据）。
 *  跳过/完成写 localStorage 标记，不再自动弹；设置菜单可重新查看。 */
export const TOUR_SEEN_KEY = 'geeknav-tour-v1'

type Phase = 'idle' | 'welcome' | 'tour'

interface TourState {
  phase: Phase
  step: number
  /** 当前页是否正在用演示数据（页面注入时置位，横幅据此显示） */
  demoActive: boolean
  setDemoActive: (v: boolean) => void
  maybeWelcome: () => void
  start: () => void
  skip: () => void
  finish: () => void
  setStep: (n: number) => void
}

function markSeen() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch { /* 忽略 */ }
}

export const useTourStore = create<TourState>((set) => ({
  phase: 'idle',
  step: 0,
  demoActive: false,
  setDemoActive: (demoActive) => set({ demoActive }),
  maybeWelcome: () => {
    try {
      if (!localStorage.getItem(TOUR_SEEN_KEY)) set({ phase: 'welcome' })
    } catch { /* 隐私模式读不到就当看过，不打扰 */ }
  },
  start: () => set({ phase: 'tour', step: 0 }),
  skip: () => { markSeen(); set({ phase: 'idle', step: 0, demoActive: false }) },
  finish: () => { markSeen(); set({ phase: 'idle', step: 0, demoActive: false }) },
  setStep: (step) => set({ step }),
}))

/** 引导进行中 = 演示数据模式开启 */
export const useTourDemo = () => useTourStore((s) => s.phase === 'tour')

/**
 * 引导中且无登录用户（首帧缓存同步可知）：演示数据首帧同步预置，
 * 不等 fetch。已登录用户走真实数据，空数据时仍由各页加载后注入演示；
 * 无缓存但有会话的极少数情况，真实数据后到会替换演示（各页 reconcile）。
 */
export const isTourGuestDemo = () =>
  useTourStore.getState().phase === 'tour' && !useAuthStore.getState().user
