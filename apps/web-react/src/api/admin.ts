import { apiFetch, jsonBody } from './client'
import type { AuthUser, UserRole } from './types'

/** 管理员面板（仅 admin，后端 Roles('admin') 强制；普通用户 403） */
export const adminApi = {
  listUsers: async (): Promise<AuthUser[]> =>
    (await apiFetch<{ users: AuthUser[] }>('/users')).users,
  setRole: (id: number, role: UserRole) =>
    apiFetch<{ user: AuthUser }>(`/users/${id}/role`, { method: 'PATCH', ...jsonBody({ role }) }),
  removeUser: (id: number) => apiFetch<{ ok: true }>(`/users/${id}`, { method: 'DELETE' }),
}

/** 登录/发信配置（站点设置；secret 只回掩码，留空保存不改，env 锁定只读） */
export interface AuthConfigField { value: string; locked: boolean; set: boolean }
export interface AuthConfigView {
  fields: Record<string, AuthConfigField>
  enabled: { oidcEnabled: boolean; googleEnabled: boolean; githubEnabled: boolean; registerEnabled: boolean; opsWriteEnabled: boolean; opsTerminalEnabled: boolean }
  configured: { oidc: boolean; google: boolean; github: boolean; mail: boolean }
  callbacks: { oidc: string; google: string; github: string }
}
export const authConfigApi = {
  get: () => apiFetch<AuthConfigView>('/auth/admin/config'),
  save: (patch: Record<string, string | boolean | null>) =>
    apiFetch<AuthConfigView>('/auth/admin/config', { method: 'PUT', ...jsonBody(patch) }),
  testOidc: (issuer: string) =>
    apiFetch<{ ok: true; issuer: string; pathConvention: boolean }>(
      '/auth/admin/config/test-oidc', { method: 'POST', ...jsonBody({ issuer }) }),
  testMail: (to: string, values: Record<string, string>) =>
    apiFetch<{ ok: true; via: 'smtp' | 'resend'; to: string }>(
      '/auth/admin/config/test-mail', { method: 'POST', ...jsonBody({ to, values }) }),
}
