import type { NavGroup, NavItem } from '@/api/types'

/**
 * 文件夹树工具（多层嵌套）：NavItem.type='folder' 时 children=直属链接、
 * folders=子文件夹（可为空）。所有遍历都递归，空文件夹不丢。
 */

/** 文件夹（含自身）下全部链接，去重 */
export function collectFolderLinks(folder: NavItem, out = new Map<string, NavItem>()): NavItem[] {
  for (const c of folder.children) out.set(c.id, c)
  for (const sub of folder.folders) collectFolderLinks(sub, out)
  return [...out.values()]
}

/** 文件夹（含自身）下链接总数（去重） */
export const countFolderLinks = (folder: NavItem): number => collectFolderLinks(folder).length

/** 文件夹（含自身）下子文件夹总数 */
export function countSubFolders(folder: NavItem): number {
  return folder.folders.reduce((n, sub) => n + 1 + countSubFolders(sub), 0)
}

export interface FlatFolder {
  folder: NavItem
  group: NavGroup
  /** 从根层到本文件夹的路径名，如 ['工作', '项目', 'A'] */
  path: string[]
  depth: number
}

/** 展开一棵/全部分组的文件夹树（先序），带路径，供选择器/菜单/搜索用 */
export function flattenFolders(groups: NavGroup[]): FlatFolder[] {
  const out: FlatFolder[] = []
  const walk = (folder: NavItem, group: NavGroup, path: string[]) => {
    const next = [...path, folder.title]
    out.push({ folder, group, path: next, depth: next.length })
    for (const sub of folder.folders) walk(sub, group, next)
  }
  for (const group of groups)
    for (const item of group.items)
      if (item.type === 'folder') walk(item, group, [])
  return out
}

/** 在全部分组里按 id 找文件夹（任意层级），返回节点与所属分组 */
export function findFolder(groups: NavGroup[], id: string): { folder: NavItem; group: NavGroup } | null {
  const walk = (folder: NavItem, group: NavGroup): { folder: NavItem; group: NavGroup } | null => {
    if (folder.id === id) return { folder, group }
    for (const sub of folder.folders) {
      const hit = walk(sub, group)
      if (hit) return hit
    }
    return null
  }
  for (const group of groups)
    for (const item of group.items)
      if (item.type === 'folder') {
        const hit = walk(item, group)
        if (hit) return hit
      }
  return null
}

/** 文件夹自身 + 全部后代 id（编辑时父级选择器排除，防环） */
export function folderSubtreeIds(folder: NavItem, out = new Set<string>()): Set<string> {
  out.add(folder.id)
  for (const sub of folder.folders) folderSubtreeIds(sub, out)
  return out
}
