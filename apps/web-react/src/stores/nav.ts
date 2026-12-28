import { create } from 'zustand'
import * as navApi from '@/api/nav'
import { fetchGroups } from '@/api/nav'
import { ApiError } from '@/api/client'
import type { ItemStatus, NavGroup, NavItem } from '@/api/types'
import { collectFolderLinks } from '@/utils/folder-tree'

interface NavState {
  groups: NavGroup[]
  loading: boolean
  error: string
  loaded: boolean
  editMode: boolean
  searchQuery: string
  setSearchQuery: (q: string) => void
  setGroups: (groups: NavGroup[]) => void
  setEditMode: (v: boolean) => void
  load: (force?: boolean) => Promise<void>
  refreshStatus: (mode: 'lan' | 'wan') => Promise<void>
  mutate: <T>(fn: () => Promise<T>) => Promise<T>
  createGroup: (input: Parameters<typeof navApi.createGroup>[0]) => Promise<unknown>
  updateGroup: (id: number, input: navApi.GroupInput) => Promise<unknown>
  deleteGroup: (id: number) => Promise<unknown>
  createItem: (input: Parameters<typeof navApi.createItem>[0]) => Promise<unknown>
  updateItem: (id: number, input: navApi.ItemInput) => Promise<unknown>
  deleteItem: (id: number) => Promise<unknown>
  createFolder: (input: Parameters<typeof navApi.createFolder>[0]) => Promise<unknown>
  updateFolder: (id: number, input: Omit<navApi.FolderInput, 'groupId'>) => Promise<unknown>
  deleteFolder: (id: number) => Promise<unknown>
  setHidden: (kind: 'groups' | 'items' | 'folders', id: number, hide: boolean) => Promise<unknown>
}

let statusSeq = 0
let loadSeq = 0

export const useNavStore = create<NavState>((set, get) => {
  async function load(force = false) {
    if (get().loaded && !force) return
    // 竞态守卫：访客首拉未回时登录触发强制重拉，旧请求后到不能覆盖新结果
    const seq = ++loadSeq
    set({ loading: true, error: '' })
    try {
      const groups = await fetchGroups()
      if (seq !== loadSeq) return
      set({ groups, loaded: true })
    } catch (e) {
      if (seq !== loadSeq) return
      set({ error: e instanceof ApiError ? e.message : '加载失败，请稍后重试' })
    } finally {
      if (seq === loadSeq) set({ loading: false })
    }
  }
  /** CRUD 后强制重拉，保证与后端权限/隐藏结果一致（不做本地乐观猜测） */
  async function mutate<T>(fn: () => Promise<T>): Promise<T> {
    const r = await fn()
    await load(true)
    return r
  }
  return {
    groups: [],
    loading: false,
    error: '',
    loaded: false,
    editMode: false,
    searchQuery: '',
    setSearchQuery: (searchQuery) => set({ searchQuery }),
    setGroups: (groups) => set({ groups }),
    setEditMode: (editMode) => set({ editMode }),
    load,
    mutate,
    /**
     * 状态点异步探测：只问带 lanUrl 的条目，失败静默（保持 unknown），
     * 不阻塞首屏渲染；文件夹状态由子项聚合（任一在线=在线，全离线=离线）。
     */
    refreshStatus: async (mode) => {
      const seq = ++statusSeq
      const ids: number[] = []
      for (const g of get().groups) for (const item of g.items) {
        if (item.type === 'folder') {
          for (const c of collectFolderLinks(item)) if (c.lanUrl) ids.push(Number(c.id))
        } else if (item.lanUrl) ids.push(Number(item.id))
      }
      if (!ids.length) return
      try {
        const { results } = await navApi.fetchItemStatus(ids, mode)
        if (seq !== statusSeq) return
        const byId = new Map(results.map((r) => [String(r.id), r.status as ItemStatus]))
        set({
          groups: get().groups.map((g) => ({
            ...g,
            items: g.items.map((item) => {
              if (item.type !== 'folder')
                return item.lanUrl ? { ...item, status: byId.get(item.id) ?? 'unknown' } : item
              // 递归刷新任意层级：链接状态回填，文件夹按后代聚合
              const refresh = (folder: NavItem): NavItem => {
                const children = folder.children.map((c) =>
                  c.lanUrl ? { ...c, status: byId.get(c.id) ?? 'unknown' } : c)
                const folders = folder.folders.map(refresh)
                const sts = collectFolderLinks({ ...folder, children, folders })
                  .map((c) => byId.get(c.id)).filter(Boolean)
                const status: ItemStatus = !sts.length ? folder.status
                  : sts.includes('online') ? 'online'
                  : sts.every((s) => s === 'offline') ? 'offline' : 'unknown'
                return { ...folder, children, folders, status }
              }
              return refresh(item)
            }),
          })),
        })
      } catch { /* 探测失败保持 unknown，不打扰用户 */ }
    },
    createGroup: (input) => mutate(() => navApi.createGroup(input)),
    updateGroup: (id, input) => mutate(() => navApi.updateGroup(id, input)),
    deleteGroup: (id) => mutate(() => navApi.deleteGroup(id)),
    createItem: (input) => mutate(() => navApi.createItem(input)),
    updateItem: (id, input) => mutate(() => navApi.updateItem(id, input)),
    deleteItem: (id) => mutate(() => navApi.deleteItem(id)),
    createFolder: (input) => mutate(() => navApi.createFolder(input)),
    updateFolder: (id, input) => mutate(() => navApi.updateFolder(id, input)),
    deleteFolder: (id) => mutate(() => navApi.deleteFolder(id)),
    setHidden: (kind, id, hide) => mutate(() => navApi.setHidden(kind, id, hide)),
  }
})
