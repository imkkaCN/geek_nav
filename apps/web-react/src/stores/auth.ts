import { create } from 'zustand'
import * as authApi from '@/api/auth'
import type { AuthUser } from '@/api/types'

const CACHE_KEY = 'geeknav-auth-cache-v2'
const LEGACY_CACHE_KEY = 'home-nav-auth-cache-v2'

/** 首帧缓存：同步读 localStorage，避免刷新时登录按钮闪烁（与 Vue 版同 key） */
function readCache(): AuthUser | null {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || localStorage.getItem(LEGACY_CACHE_KEY) || 'null') as AuthUser | null } catch { return null }
}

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
    const u = await authApi.fetchMe()
    useAuthStore.getState().setUser(u)
    set({ checked: true })
  },
  logout: async () => {
    await authApi.logout()
    useAuthStore.getState().setUser(null)
  },
}))

export const useIsLoggedIn = () => useAuthStore((s) => !!s.user)
export const useIsAdmin = () => useAuthStore((s) => s.user?.role === 'admin')
