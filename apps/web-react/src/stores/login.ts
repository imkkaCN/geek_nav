import { create } from 'zustand'

/** 全站统一登录弹框：所有站内登录入口都打开同一个弹框（不再跳 /login 页）。
 *  /login 路由保留给直达/回调/分享链接。redirect 为登录成功后要去的站内路径。 */
interface LoginState {
  open: boolean
  redirect?: string
  openLogin: (redirect?: string) => void
  closeLogin: () => void
}

export const useLoginStore = create<LoginState>((set) => ({
  open: false,
  redirect: undefined,
  openLogin: (redirect) => set({ open: true, redirect }),
  closeLogin: () => set({ open: false, redirect: undefined }),
}))

export const openLogin = (redirect?: string) => useLoginStore.getState().openLogin(redirect)
