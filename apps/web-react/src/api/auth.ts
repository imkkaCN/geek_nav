import { API_BASE, apiFetch, jsonBody, ApiError } from './client'
import type { AuthProviders, AuthUser } from './types'
import { showAuthTransition } from '@/stores/transition'

/**
 * 只有 401 才是「未登录」；网络抖动/502/容器重启等瞬时失败必须抛错，
 * 不能当未登录——否则首页登录态好好的，点个人中心时一次请求失败
 * 就把登录态清掉、闪登录卡甚至跳登录页（会话 cookie 其实还有效）。
 */
export async function fetchMe(): Promise<AuthUser | null> {
  try {
    const { user } = await apiFetch<{ user: AuthUser }>('/auth/me')
    return user
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null
    throw e
  }
}
export async function fetchProviders(): Promise<AuthProviders | null> {
  try {
    const providers = await apiFetch<AuthProviders>('/auth/providers')
    writeProvidersCache(providers)
    return providers
  } catch {
    return null
  }
}
/**
 * providers 首帧缓存（仅布尔开关，无密钥）：登录卡同步知道是否 OIDC，
 * 直接渲染对应卡片，不再先闪加载/本地卡再跳 IdP。App 启动时预热，
 * 登录卡打开时仍后台刷新校准。
 */
const PROVIDERS_CACHE_KEY = 'geeknav-auth-providers-v1'
export function readProvidersCache(): AuthProviders | null {
  try { return JSON.parse(localStorage.getItem(PROVIDERS_CACHE_KEY) || 'null') as AuthProviders | null } catch { return null }
}
function writeProvidersCache(providers: AuthProviders) {
  try { localStorage.setItem(PROVIDERS_CACHE_KEY, JSON.stringify(providers)) } catch { /* 隐私模式忽略 */ }
}
export async function sendEmailCode(email: string): Promise<{ ok: true; expiresInSec: number }> {
  return apiFetch('/auth/email/send-code', { method: 'POST', ...jsonBody({ email }) })
}
export async function loginByEmailCode(email: string, code: string): Promise<AuthUser> {
  const { user } = await apiFetch<{ user: AuthUser }>('/auth/email/login', {
    method: 'POST', ...jsonBody({ email, code }),
  })
  return user
}
/** 忘记密码（本地登录）：邮箱验证码重置，成功后用新密码登录（不自动建会话） */
export async function resetPasswordByEmailCode(
  email: string, code: string, password: string, confirmPassword: string,
): Promise<void> {
  await apiFetch('/auth/password/reset', {
    method: 'POST', ...jsonBody({ email, code, password, confirmPassword }),
  })
}
/** 邮箱+密码注册（无 SMTP/OAuth 时的建号入口）；成功即建会话自动登录 */
export async function registerByPassword(
  email: string, password: string, confirmPassword: string,
): Promise<AuthUser> {
  const { user } = await apiFetch<{ user: AuthUser }>('/auth/register', {
    method: 'POST', ...jsonBody({ email, password, confirmPassword }),
  })
  return user
}
export async function loginByPassword(email: string, password: string): Promise<AuthUser> {
  const { user } = await apiFetch<{ user: AuthUser }>('/auth/password/login', {
    method: 'POST', ...jsonBody({ email, password }),
  })
  return user
}
export function googleLoginUrl(): string { return `${API_BASE}/auth/google` }
export function githubLoginUrl(): string { return `${API_BASE}/auth/github` }
/** 点登录入口：配置了 OIDC 就经全屏过渡直跳 IdP（忘记密码在 IdP 页），
 *  返回 true；未配置返回 false，调用方再打开本地登录卡。 */
export async function startLogin(redirect?: string): Promise<boolean> {
  const providers = readProvidersCache() ?? await fetchProviders()
  if (!providers?.oidc?.configured) return false
  const back = redirect && redirect !== '/login'
    ? redirect
    : `${window.location.pathname}${window.location.search}`
  showAuthTransition('正在跳转登录…')
  window.setTimeout(() => {
    window.location.assign(oidcLoginUrl(back === '/login' ? '/' : back))
  }, 180)
  return true
}
export function oidcLoginUrl(redirect?: string, stepUp = false, forgotPassword = false): string {
  const params = new URLSearchParams()
  if (redirect) params.set('redirect', redirect)
  // stepUp：强制 IdP 重新认证（max_age=0）。敏感操作要求 10 分钟内
  // 认证过，普通 SSO 无感回跳不刷新认证时间，点了也过不了。
  if (stepUp) params.set('stepup', '1')
  // forgotPassword：直达 IdP 忘记密码页（后端转 first_screen=reset_password）
  if (forgotPassword) params.set('forgot', '1')
  const qs = params.toString()
  return qs ? `${API_BASE}/auth/oidc?${qs}` : `${API_BASE}/auth/oidc`
}

/** Passkey（WebAuthn）：访客创建即自动建号登录；已登录绑定新设备 */
export async function passkeyRegister(): Promise<AuthUser> {
  const { startRegistration } = await import('@simplewebauthn/browser')
  const options = await apiFetch<Parameters<typeof startRegistration>[0]['optionsJSON']>(
    '/auth/passkey/register/options', { method: 'POST', ...jsonBody({}) })
  const response = await startRegistration({ optionsJSON: options })
  const { user } = await apiFetch<{ user: AuthUser }>('/auth/passkey/register/verify', {
    method: 'POST', ...jsonBody({ response }),
  })
  return user
}
export async function passkeyLogin(): Promise<AuthUser> {
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const options = await apiFetch<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
    '/auth/passkey/login/options', { method: 'POST', ...jsonBody({}) })
  const response = await startAuthentication({ optionsJSON: options })
  const { user } = await apiFetch<{ user: AuthUser }>('/auth/passkey/login/verify', {
    method: 'POST', ...jsonBody({ response }),
  })
  return user
}
export interface PasskeyItem {
  id: number; name: string; deviceType: string | null; backedUp: boolean
  createdAt: string; lastUsedAt: string | null
}
export function fetchPasskeys(): Promise<PasskeyItem[]> {
  return apiFetch('/auth/passkey/list')
}
export async function deletePasskey(id: number): Promise<void> {
  await apiFetch(`/auth/passkey/${id}`, { method: 'DELETE' })
}
export async function logout(): Promise<string | null> {
  const r = await apiFetch<{ redirectUrl?: string | null }>('/auth/logout', { method: 'POST' })
    .catch(() => null)
  return r?.redirectUrl ?? null
}
export async function updateProfile(patch: { nickname?: string; avatarUrl?: string; bio?: string }): Promise<AuthUser> {
  const { user } = await apiFetch<{ user: AuthUser }>('/users/me', {
    method: 'PATCH', ...jsonBody(patch),
  })
  return user
}
export type FeatureKey = 'docker' | 'monitor' | 'prompts' | 'skills' | 'notes' | 'todos' | 'terminal'
export type FeatureMap = Record<FeatureKey, boolean>
export async function fetchFeatures(): Promise<FeatureMap> {
  const { features } = await apiFetch<{ features: FeatureMap }>('/users/me/features')
  return features
}
export async function updateFeatures(patch: Partial<FeatureMap>): Promise<FeatureMap> {
  const { features } = await apiFetch<{ features: FeatureMap }>('/users/me/features', {
    method: 'PATCH', ...jsonBody({ features: patch }),
  })
  return features
}
/** 头像上传（前端裁剪为正方形后调用；后端魔数/大小校验，≤2MB） */
export async function uploadAvatar(blob: Blob): Promise<{ avatarUrl: string; absoluteUrl?: string }> {
  const fd = new FormData()
  fd.append('file', blob, 'avatar.png')
  return apiFetch('/users/me/avatar', { method: 'POST', body: fd })
}
export async function deleteAvatar(): Promise<{ ok: true; avatarUrl: string | null }> {
  return apiFetch('/users/me/avatar', { method: 'DELETE' })
}
export async function changePassword(currentPassword: string, newPassword: string, confirmPassword: string): Promise<void> {
  await apiFetch('/users/me/password', {
    method: 'POST', ...jsonBody({ currentPassword, newPassword, confirmPassword }),
  })
}
