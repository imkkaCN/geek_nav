import type { AuthUser, Visibility } from '@/api/types'
import { translateText } from '@/lib/i18n'

/** 与后端一致：私有仅 owner 可改；公共仅管理员可改（普通用户只能个人隐藏） */
export function canManage(
  row: { visibility?: Visibility; ownerId?: number | null },
  user: AuthUser | null,
): boolean {
  if (!user) return false
  if (row.visibility === 'public') return user.role === 'admin'
  return row.ownerId === user.id
}
export function isMine(
  row: { visibility?: Visibility; ownerId?: number | null },
  user: AuthUser | null,
): boolean {
  return !!user && row.visibility !== 'public' && row.ownerId === user.id
}
export const errMsg = (e: unknown, fallback = '操作失败，请重试') =>
  translateText(e instanceof Error && e.message ? e.message : fallback)
