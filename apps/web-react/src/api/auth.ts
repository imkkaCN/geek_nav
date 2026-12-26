import { API_BASE, apiFetch, jsonBody } from './client'
import type { AuthProviders, AuthUser } from './types'

export async function fetchMe(): Promise<AuthUser | null> {
  try {
    const { user } = await apiFetch<{ user: AuthUser }>('/auth/me')
    return user
  } catch {
    return null
  }
}
export async function fetchProviders(): Promise<AuthProviders | null> {
  try {
    return await apiFetch<AuthProviders>('/auth/providers')
  } catch {
    return null
  }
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
export async function loginByPassword(email: string, password: string): Promise<AuthUser> {
  const { user } = await apiFetch<{ user: AuthUser }>('/auth/password/login', {
    method: 'POST', ...jsonBody({ email, password }),
  })
  return user
}
export function googleLoginUrl(): string { return `${API_BASE}/auth/google` }
export function githubLoginUrl(): string { return `${API_BASE}/auth/github` }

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
export async function logout(): Promise<void> {
  await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined)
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
export async function uploadAvatar(blob: Blob): Promise<{ avatarUrl: string }> {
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
