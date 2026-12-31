import { create } from 'zustand'
import { useAuthStore } from '@/stores/auth'
import { updatePrefs } from '@/api/personal'

/** 首次打开全站功能引导：欢迎卡 -> 跨页聚光灯步骤；引导期间 demo=true，
 *  未登录/无数据的页面据此渲染前端演示数据（不写后端、不落业务数据）。
 *  欢迎卡一出现即写 localStorage 标记（直接关页面也不再弹，只弹一次）；
 *  登录用户另同步账号 prefs.tourSeen，换设备以账号标记为准。
 *  设置菜单可重新查看（start 不受标记影响）。 */
export const TOUR_SEEN_KEY = 'geeknav-tour-v1'

type Phase = 'idle' | 'welcome' | 'tour'

interface TourState {
  phase: Phase
  step: number
  /** 当前页是否正在用演示数据（页面注入时置位，横幅据此显示） */
  demoActive: boolean
  /** 登录用户的账号标记是否已从 prefs 同步回来；未回来前欢迎卡先等，
   *  免得账号已看过、新设备本地无标记时抢先弹出 */
  accountResolved: boolean
  /** maybeWelcome 时账号标记还没回来，先记下待决，同步回来再决定弹不弹 */
  welcomePending: boolean
  setDemoActive: (v: boolean) => void
  maybeWelcome: () => void
  /** prefs 同步结果：账号已看则写本地并收起待决/已弹的欢迎卡；
   *  账号未看且本地也未看、且有待决时才弹（出现即记本地） */
  resolveAccountSeen: (seen: boolean) => void
  start: () => void
  skip: () => void
  finish: () => void
  setStep: (n: number) => void
}

export function isTourSeenLocal(): boolean {
  try { return !!localStorage.getItem(TOUR_SEEN_KEY) } catch { return true }
}
export function markTourSeenLocal() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch { /* 忽略 */ }
}
/** 记本地 + 已登录时同步账号（失败保留本地，下次登录 syncPrefs 会回写） */
function markSeen() {
  markTourSeenLocal()
  if (useAuthStore.getState().user)
    void updatePrefs({ tourSeen: true }).catch(() => undefined)
}

export const useTourStore = create<TourState>((set, get) => ({
  phase: 'idle',
  step: 0,
  demoActive: false,
  accountResolved: false,
  welcomePending: false,
  setDemoActive: (demoActive) => set({ demoActive }),
  maybeWelcome: () => {
    if (isTourSeenLocal()) return
    // 已登录但账号标记未同步回来：先等 prefs，避免已看过的账号在新设备重复弹
    if (useAuthStore.getState().user && !get().accountResolved) {
      set({ welcomePending: true })
      return
    }
    markSeen() // 出现即记：直接关页面/不点跳过也不再弹
    set({ phase: 'welcome' })
  },
  resolveAccountSeen: (seen) => {
    const pending = get().welcomePending
    set({ accountResolved: true, welcomePending: false })
    if (seen) {
      markTourSeenLocal()
      if (get().phase === 'welcome') set({ phase: 'idle' })
      return
    }
    if (pending && !isTourSeenLocal() && get().phase === 'idle') {
      markSeen()
      set({ phase: 'welcome' })
    }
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
