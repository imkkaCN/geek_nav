import { create } from 'zustand'
import * as authApi from '@/api/auth'
import type { AuthUser } from '@/api/types'
import { hideAuthTransition, showAuthTransition, useTransitionStore } from '@/stores/transition'

const CACHE_KEY = 'geeknav-auth-cache-v2'
const LEGACY_CACHE_KEY = 'home-nav-auth-cache-v2'

/** 首帧缓存：同步读 localStorage，避免刷新时登录按钮闪烁（与 Vue 版同 key） */
function readCache(): AuthUser | null {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || localStorage.getItem(LEGACY_CACHE_KEY) || 'null') as AuthUser | null } catch { return null }
}

let refreshing: Promise<void> | null = null

interface AuthState {
  user: AuthUser | null
  checked: boolean
  setUser: (u: AuthUser | null) => void
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: readCache(),
  checked: false,
  setUser: (u) => {
    if (u) localStorage.setItem(CACHE_KEY, JSON.stringify(u))
    else { localStorage.removeItem(CACHE_KEY); localStorage.removeItem(LEGACY_CACHE_KEY) }
    set({ user: u })
  },
  refresh: async () => {
    // 瞬时失败（网络/502/部署重启）保留现有登录态重试，绝不误清；
    // 只有 fetchMe 明确回未登录（401）才清。并发 refresh 共用同一次。
    if (refreshing) return refreshing
    refreshing = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const u = await authApi.fetchMe()
          useAuthStore.getState().setUser(u)
          set({ checked: true })
          return
        } catch {
          if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
        }
      }
      // 三次都失败：保持缓存登录态，checked 仍算完成避免页面一直转圈；
      // 下次进页面/刷新会再校准
      set({ checked: true })
    })().finally(() => { refreshing = null })
    return refreshing
  },
  logout: async () => {
    if (useTransitionStore.getState().phase === 'in') return // 防重复点
    // 先淡入过渡遮罩再请求：中间不闪未登录界面/中间页，跳转在遮罩下完成
    showAuthTransition('正在退出…')
    const redirectUrl = await authApi.logout()
    // 只清首帧缓存不清内存登录态：当前页在遮罩下保持原样直至跳走，
    // 新页面首帧即未登录；OIDC 时整页跳 IdP 注销会话，本地回首页。
    localStorage.removeItem(CACHE_KEY)
    localStorage.removeItem(LEGACY_CACHE_KEY)
    window.location.assign(redirectUrl || '/')
    // 导航被拦截等异常兜底：遮罩不永久残留（正常跳走时页面已卸载）
    window.setTimeout(hideAuthTransition, 10000)
  },
}))

export const useIsLoggedIn = () => useAuthStore((s) => !!s.user)
export const useIsAdmin = () => useAuthStore((s) => s.user?.role === 'admin')
