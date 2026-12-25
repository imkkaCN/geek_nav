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
