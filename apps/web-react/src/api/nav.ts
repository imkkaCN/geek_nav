import { apiFetch, jsonBody, USE_MOCK } from './client'
import { mockGroups } from './mock'
import type { NavFolderDto, NavGroup, NavGroupDto, NavItem, NavItemDto, Visibility } from './types'

function toItem(dto: NavItemDto): NavItem {
  return {
    id: String(dto.id),
    groupId: String(dto.groupId),
    title: dto.title,
    url: dto.url,
    lanUrl: dto.lanUrl ?? undefined,
    description: dto.description ?? undefined,
    icon: dto.iconUrl ?? undefined,
    type: 'link',
    status: 'unknown', // 初始未知，状态点由 /items/status 异步探测后更新（不阻塞渲染）
    children: [],
    folders: [],
    visibility: dto.visibility,
    ownerId: dto.ownerId,
    sort: dto.sort,
  }
}
function toFolder(dto: NavFolderDto): NavItem {
  return {
    id: `folder-${dto.id}`,
    groupId: String(dto.groupId),
    parentId: dto.parentId != null ? `folder-${dto.parentId}` : null,
    title: dto.name,
    description: dto.description ?? undefined,
    url: '',
    icon: dto.icon ?? undefined,
    type: 'folder',
    status: 'unknown',
    children: dto.items.map(toItem),
    // 子文件夹递归映射；空文件夹（无链接无子级）同样保留展示
    folders: (dto.folders ?? []).map(toFolder),
    visibility: dto.visibility,
    ownerId: dto.ownerId,
    sort: dto.sort,
  }
}
function toGroup(dto: NavGroupDto): NavGroup {
  // 文件夹内（任意层级）的条目只在文件夹视图里出现，避免与分组直属条目重复展示
  const collectIds = (f: NavFolderDto): number[] =>
    [...f.items.map((i) => i.id), ...(f.folders ?? []).flatMap(collectIds)]
  const inFolder = new Set(dto.folders.flatMap(collectIds))
  return {
    id: String(dto.id),
    name: dto.name,
    icon: dto.icon ?? undefined,
    visibility: dto.visibility,
    ownerId: dto.ownerId,
    sort: dto.sort,
    // 链接与文件夹按统一 sort 合并（拖拽排序写入链接 sort 以相对文件夹定位；
    // 文件夹自身 sort 无接口可改，见阶段汇报 api 缺口）
    items: [
      ...dto.items.filter((i) => !inFolder.has(i.id)).map(toItem),
      ...dto.folders.map(toFolder),
    ].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id.localeCompare(b.id)),
  }
}

/** GET /api/groups -> { groups }；空数组是合法结果（空状态），不再兜底请求不存在的 /items */
export async function fetchGroups(): Promise<NavGroup[]> {
  if (USE_MOCK) return mockGroups
  const { groups } = await apiFetch<{ groups: NavGroupDto[] }>('/groups')
  return groups.map(toGroup)
}

/** ---- CRUD（写接口需登录；公共内容仅管理员，后端强制） ---- */
export interface GroupInput { name?: string; icon?: string; visibility?: Visibility }
export interface ItemInput {
  groupId?: number; title?: string; url?: string; lanUrl?: string
  description?: string; iconUrl?: string; visibility?: Visibility
}
export interface FolderInput { groupId?: number; parentId?: number | null; name?: string; description?: string; icon?: string; visibility?: Visibility }

export const createGroup = (input: Required<Pick<GroupInput, 'name'>> & GroupInput) =>
  apiFetch<NavGroupDto>('/groups', { method: 'POST', ...jsonBody(input) })
export const updateGroup = (id: number, input: GroupInput) =>
  apiFetch<NavGroupDto>(`/groups/${id}`, { method: 'PATCH', ...jsonBody(input) })
export const deleteGroup = (id: number) =>
  apiFetch<{ ok: true }>(`/groups/${id}`, { method: 'DELETE' })
export const reorderGroups = (entries: Array<{ id: number; sort: number }>) =>
  apiFetch<{ ok: true }>('/groups/reorder', { method: 'POST', ...jsonBody({ entries }) })

export const createItem = (input: Required<Pick<ItemInput, 'groupId' | 'title' | 'url'>> & ItemInput) =>
  apiFetch<NavItemDto>('/items', { method: 'POST', ...jsonBody(input) })
export const updateItem = (id: number, input: ItemInput) =>
  apiFetch<NavItemDto>(`/items/${id}`, { method: 'PATCH', ...jsonBody(input) })
export const deleteItem = (id: number) =>
  apiFetch<{ ok: true }>(`/items/${id}`, { method: 'DELETE' })
export const reorderItems = (entries: Array<{ id: number; sort: number }>) =>
  apiFetch<{ ok: true }>('/items/reorder', { method: 'POST', ...jsonBody({ entries }) })

export const createFolder = (input: Required<Pick<FolderInput, 'groupId' | 'name'>> & FolderInput) =>
  apiFetch<NavFolderDto>('/folders', { method: 'POST', ...jsonBody(input) })
export const updateFolder = (id: number, input: Omit<FolderInput, 'groupId'>) =>
  apiFetch<NavFolderDto>(`/folders/${id}`, { method: 'PATCH', ...jsonBody(input) })
export const deleteFolder = (id: number) =>
  apiFetch<{ ok: true }>(`/folders/${id}`, { method: 'DELETE' })
export const folderToGroup = (id: number) =>
  apiFetch<{ ok: true; groupId: number; groupName: string }>(`/folders/${id}/to-group`, { method: 'POST' })
export const addItemToFolder = (folderId: number, itemId: number) =>
  apiFetch<{ ok: true }>(`/folders/${folderId}/items`, { method: 'POST', ...jsonBody({ itemId }) })
export const removeItemFromFolder = (folderId: number, itemId: number) =>
  apiFetch<{ ok: true }>(`/folders/${folderId}/items/${itemId}`, { method: 'DELETE' })

/** 个人隐藏公共内容（只影响自己） */
export const setHidden = (kind: 'groups' | 'items' | 'folders', id: number, hide: boolean) =>
  apiFetch<{ ok: true; hidden: boolean }>(`/${kind}/${id}/hide`, { method: hide ? 'POST' : 'DELETE' })
export const listHidden = () =>
  apiFetch<{ hidden: Array<{ id: number; targetType: string; targetId: number; name?: string | null }> }>('/hidden')

export const reorderFolderItems = (folderId: number, entries: Array<{ id: number; sort: number }>) =>
  apiFetch<{ ok: true }>(`/folders/${folderId}/reorder`, { method: 'POST', ...jsonBody({ entries }) })
/** 文件夹自身排序（与链接同一 sort 空间） */
export const reorderFolders = (entries: Array<{ id: number; sort: number }>) =>
  apiFetch<{ ok: true }>('/folders/reorder', { method: 'POST', ...jsonBody({ entries }) })
/** 状态点探测：后端只探带 lanUrl 的条目；mode 决定探内网/外网地址 */
export const fetchItemStatus = (ids: number[], mode: 'lan' | 'wan') =>
  apiFetch<{ mode: string; results: Array<{ id: number; status: 'online' | 'offline' | 'unknown'; ms: number | null }> }>(
    '/items/status', { method: 'POST', ...jsonBody({ ids, mode }) })

/** 原始 DTO（导入导出用，含 folders[].items 嵌套） */
export async function fetchGroupsRaw(): Promise<NavGroupDto[]> {
  const { groups } = await apiFetch<{ groups: NavGroupDto[] }>('/groups')
  return groups
}

/** 分组/标签/文件夹图标上传，返回 /uploads/nav-icons/... 链接 */
export async function uploadNavIcon(file: File): Promise<{ url: string }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch('/nav/icon/upload', { method: 'POST', body: fd })
}

/** 批量导入一片（书签/备份导航部分）：后端一事务落库，只验 URL 格式不探活 */
export interface ImportNavFolder {
  name: string; icon?: string | null; description?: string | null
  itemUrls: string[]; folders?: ImportNavFolder[]
}
export interface ImportNavGroup {
  name: string; icon?: string | null; countGroup?: boolean
  items: Array<{ title: string; url: string; lanUrl?: string | null; description?: string | null; iconUrl?: string | null }>
  folders: ImportNavFolder[]
}
export interface ImportNavResult { created: number; skipped: number; failed: number; errors: string[] }
export const importNavBatch = (groups: ImportNavGroup[]) =>
  apiFetch<ImportNavResult>('/nav/import', { method: 'POST', ...jsonBody({ groups }) })
