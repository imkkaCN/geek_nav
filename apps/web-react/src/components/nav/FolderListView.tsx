'use client'
import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowUpFromLine, ChevronDown, ChevronRight, EyeOff, Folder as FolderIcon,
  FolderOpen, FolderPlus, LayoutGrid, Link2, Pencil, Pin, X,
} from 'lucide-react'
import type { NavGroup, NavItem } from '@/api/types'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import { canManage } from '@/utils/permissions'
import { countFolderLinks, countSubFolders, flattenFolders } from '@/utils/folder-tree'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Hint } from '@/components/common/hint'
import ItemIcon from './ItemIcon'
import StatusDot from './StatusDot'
import NavContextMenu from './NavContextMenu'
import { countGroupTags } from './GroupSection'

export interface FolderListViewProps {
  groups: NavGroup[]
  editMode?: boolean
  pinnedIds?: Set<string>
  onEdit: (item: NavItem) => void
  onRemove: (item: NavItem) => void
  onHide: (item: NavItem) => void
  onEditChild: (item: NavItem) => void
  onRemoveChild: (item: NavItem) => void
  onHideChild: (item: NavItem) => void
  onEjectChild: (folder: NavItem, item: NavItem) => void
  onAddItem: (group: NavGroup) => void
  onAddFolder: (group: NavGroup) => void
  onAddSubfolder: (folder: NavItem, group: NavGroup) => void
  onAddFolderLink: (folder: NavItem, group: NavGroup) => void
  onEditGroup: (group: NavGroup) => void
  onRemoveGroup: (group: NavGroup) => void
  onHideGroup: (group: NavGroup) => void
  onTogglePin: (item: NavItem) => void
}

const rowBtn = 'size-7 shrink-0 bg-transparent text-muted-foreground hover:bg-surface-2 hover:text-foreground [&_svg]:size-3.5'

/**
 * 文件夹视图：竖排列表（访达列表式）。
 * 分组为段，链接/文件夹一行一个；文件夹行点击展开，子文件夹与链接
 * 缩进排在下方（多层嵌套、空文件夹也占一行），再点收起。
 * 与宫格视图共用同一份数据与右键菜单/编辑动作，只换排布。
 */
export default function FolderListView(props: FolderListViewProps) {
  const { groups, editMode = false, pinnedIds = new Set() } = props
  const user = useAuthStore((s) => s.user)
  const linkMode = useSettingsStore((s) => s.linkMode)
  const collapsedIds = useSettingsStore((s) => s.collapsedGroupIds)
  const toggleGroupCollapsed = useSettingsStore((s) => s.toggleGroupCollapsed)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const allFolderIds = useMemo(
    () => flattenFolders(groups).map(({ folder }) => folder.id), [groups])

  const toggleFolder = (id: string) => setExpanded((cur) => {
    const next = new Set(cur)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const actions = (buttons: ReactNode) => (
    <span className="edit-badge ml-auto flex shrink-0 items-center gap-0.5">{buttons}</span>
  )
  const iconBtn = (label: string, onClick: () => void, icon: ReactNode, danger = false) => (
    <Hint label={label}>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={label}
        className={`${rowBtn} ${danger ? 'hover:text-bad' : ''}`}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick() }}>
        {icon}
      </Button>
    </Hint>
  )

  function linkRow(item: NavItem, group: NavGroup, depth: number, parent?: NavItem) {
    const manageable = canManage(item, user)
    const showHide = editMode && !!user && item.visibility === 'public'
    const href = linkMode === 'lan' ? item.lanUrl || item.url : item.url || item.lanUrl || ''
    let host = ''
    try { host = new URL(item.url || item.lanUrl || '').host } catch { /* 无 host */ }
    const row = (
      <a href={editMode ? undefined : href} target="_blank" rel="noopener"
        data-list-link-id={item.id}
        data-card-id={parent ? undefined : item.id}
        data-folder-child-id={parent ? item.id : undefined}
        data-manageable={manageable ? 1 : 0}
        onClick={(e) => { if (editMode) e.preventDefault() }}
        onDragStart={(e) => e.preventDefault()}
        style={{ paddingLeft: 12 + depth * 22 }}
        className="flex min-h-11 min-w-0 items-center gap-2.5 pr-2.5 text-foreground transition-colors select-none hover:bg-surface-2/70">
        <span aria-hidden className="w-5 shrink-0" />
        <ItemIcon title={item.title} icon={item.icon} url={item.url} size={26} />
        <span data-no-i18n className="min-w-0 truncate text-[14px] font-medium">{item.title}</span>
        {(item.description || host) && (
          <span data-no-i18n className="min-w-0 truncate text-[12.5px] text-faint max-sm:hidden">
            {item.description || host}
          </span>
        )}
        {!editMode && <span className="ml-auto shrink-0"><StatusDot status={item.status} /></span>}
        {editMode && (manageable || showHide) && actions(<>
          {!parent && iconBtn(pinnedIds.has(item.id) ? '取消置顶' : '置顶',
            () => props.onTogglePin(item),
            <Pin strokeWidth={2.2} fill={pinnedIds.has(item.id) ? 'currentColor' : 'none'} />)}
          {parent && manageable && iconBtn('移出文件夹',
            () => props.onEjectChild(parent, item), <ArrowUpFromLine strokeWidth={2.2} />)}
          {manageable && iconBtn('编辑', () => (parent ? props.onEditChild : props.onEdit)(item),
            <Pencil strokeWidth={2.2} />)}
          {showHide && iconBtn('隐藏（只影响自己）',
            () => (parent ? props.onHideChild : props.onHide)(item), <EyeOff strokeWidth={2.2} />)}
          {manageable && iconBtn('删除', () => (parent ? props.onRemoveChild : props.onRemove)(item),
            <X strokeWidth={2.4} />, true)}
        </>)}
      </a>
    )
    return (
      <NavContextMenu key={item.id}
        target={parent ? { kind: 'child', item, folder: parent, group } : { kind: 'card', item, group }}>
        {row}
      </NavContextMenu>
    )
  }

  function folderRows(folder: NavItem, group: NavGroup, depth: number): ReactNode {
    const manageable = canManage(folder, user)
    const showHide = editMode && !!user && folder.visibility === 'public'
    const open = expanded.has(folder.id)
    const links = countFolderLinks(folder)
    const subs = countSubFolders(folder)
    const empty = !folder.folders.length && !folder.children.length
    return (
      <div key={folder.id}>
        <NavContextMenu target={{ kind: 'card', item: folder, group }}>
          <div role="button" tabIndex={0} data-list-folder-id={folder.id}
            aria-expanded={open}
            aria-label={`文件夹 ${folder.title}，${links} 个链接，${subs} 个子文件夹，${open ? '已展开' : '已收起'}`}
            onClick={() => toggleFolder(folder.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFolder(folder.id) }
            }}
            style={{ paddingLeft: 12 + depth * 22 }}
            className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 pr-2.5 transition-colors select-none hover:bg-surface-2/70">
            <span aria-hidden className="grid w-5 shrink-0 place-items-center text-faint">
              {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </span>
            <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-md bg-surface-2 text-muted-foreground">
              {open
                ? <FolderOpen className="size-4" />
                : <FolderIcon className="size-4" />}
            </span>
            <span data-no-i18n className="min-w-0 truncate text-[14px] font-semibold">{folder.title}</span>
            <span className="shrink-0 text-[12.5px] text-faint">
              {empty ? '空文件夹' : `${links} 个链接${subs ? ` · ${subs} 个文件夹` : ''}`}
            </span>
            {folder.description && (
              <span data-no-i18n className="min-w-0 truncate text-[12.5px] text-faint max-sm:hidden">
                {folder.description}
              </span>
            )}
            {editMode && (manageable || showHide) && actions(<>
              {manageable && iconBtn('新建子文件夹', () => props.onAddSubfolder(folder, group),
                <FolderPlus strokeWidth={2.2} />)}
              {manageable && iconBtn('添加链接', () => props.onAddFolderLink(folder, group),
                <Link2 strokeWidth={2.2} />)}
              {manageable && iconBtn('编辑文件夹', () => props.onEdit(folder),
                <Pencil strokeWidth={2.2} />)}
              {showHide && iconBtn('隐藏（只影响自己）', () => props.onHide(folder),
                <EyeOff strokeWidth={2.2} />)}
              {manageable && iconBtn('解散文件夹（链接与下级文件夹保留）',
                () => props.onRemove(folder), <X strokeWidth={2.4} />, true)}
            </>)}
          </div>
        </NavContextMenu>
        {open && (
          <div className="divide-y divide-border/60">
            {folder.folders.map((sub) => folderRows(sub, group, depth + 1))}
            {folder.children.map((c) => linkRow(c, group, depth + 1, folder))}
            {empty && (
              <p style={{ paddingLeft: 12 + (depth + 1) * 22 + 30 }}
                className="flex min-h-11 items-center pr-2.5 text-[13px] text-faint">
                暂无内容{editMode && manageable ? '，点右侧按钮新建子文件夹或添加链接' : ''}
              </p>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div data-folder-list-view>
      <div className="mt-1 flex items-center justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[12.5px] text-muted-foreground"
          disabled={!allFolderIds.length}
          onClick={() => setExpanded(new Set(allFolderIds))}>
          全部展开
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[12.5px] text-muted-foreground"
          disabled={!expanded.size}
          onClick={() => setExpanded(new Set())}>
          全部收起
        </Button>
      </div>
      {groups.map((group) => {
        const groupManageable = canManage(group, user)
        const collapsed = !editMode && collapsedIds.includes(Number(group.id))
        return (
          <section key={group.id} className="mt-6 max-sm:mt-4">
            <NavContextMenu target={{ kind: 'group', group }}>
              <div className="relative mb-2.5 flex h-[38px] flex-nowrap items-center gap-2.5">
                <h2 className="flex h-[38px] min-w-0 shrink-0 items-center gap-2 text-[17px] leading-[38px] tracking-[-.01em]">
                  {group.icon
                    ? <img src={group.icon} alt="" className="size-[22px] shrink-0 rounded-md object-cover" />
                    : <span aria-hidden className="grid size-[22px] shrink-0 place-items-center rounded-md bg-surface-2 text-muted-foreground">
                        <LayoutGrid size={14} />
                      </span>}
                  <span data-no-i18n>{group.name}</span>
                  <span className="rounded-md border border-border px-[7px] py-px text-[12.5px] font-normal text-faint">
                    {countGroupTags(group)}
                  </span>
                  <Hint label={collapsed ? '展开分组' : '折叠分组'}>
                    <Button type="button" size="icon" variant="ghost"
                      aria-expanded={!collapsed} aria-label={collapsed ? '展开分组' : '折叠分组'}
                      className="hit-44 -ml-1 size-[30px] shrink-0 rounded-md text-faint hover:text-foreground"
                      onClick={() => toggleGroupCollapsed(Number(group.id))}>
                      <ChevronDown size={17}
                        className={`transition-transform duration-200 ${collapsed ? '-rotate-90' : ''}`} />
                    </Button>
                  </Hint>
                  {editMode && (
                    <Badge variant="outline" className="rounded-md font-normal text-muted-foreground">
                      {group.visibility === 'public' ? '公共' : '私有'}
                    </Badge>
                  )}
                </h2>
                <Separator aria-hidden className="min-w-6 flex-1" />
                {editMode && (
                  <div className="glass-panel absolute top-1/2 right-0 z-[6] flex max-w-[78vw] -translate-y-1/2 flex-nowrap gap-1 overflow-x-auto rounded-md p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {groupManageable && (
                      <Button size="sm" variant="ghost" className="h-[26px] shrink-0 px-[9px] text-[12.5px] whitespace-nowrap"
                        onClick={() => props.onAddItem(group)}>＋ 链接</Button>
                    )}
                    {groupManageable && (
                      <Button size="sm" variant="ghost" className="h-[26px] shrink-0 px-[9px] text-[12.5px] whitespace-nowrap"
                        onClick={() => props.onAddFolder(group)}>＋ 文件夹</Button>
                    )}
                    {groupManageable && (
                      <Button size="sm" variant="ghost" className="h-[26px] shrink-0 px-[9px] text-[12.5px] whitespace-nowrap"
                        onClick={() => props.onEditGroup(group)}>编辑分组</Button>
                    )}
                    {group.visibility === 'public' && !!user && (
                      <Button size="sm" variant="ghost" className="h-[26px] shrink-0 px-[9px] text-[12.5px] whitespace-nowrap"
                        onClick={() => props.onHideGroup(group)}>隐藏分组</Button>
                    )}
                    {groupManageable && (
                      <Button size="sm" variant="destructive" className="h-[26px] shrink-0 px-[9px] text-[12.5px] whitespace-nowrap"
                        onClick={() => props.onRemoveGroup(group)}>删除分组</Button>
                    )}
                  </div>
                )}
              </div>
            </NavContextMenu>
            {!collapsed && (
              <NavContextMenu target={{ kind: 'blank-group', group }}>
                <div className="divide-y divide-border/60 overflow-hidden rounded-md border border-border bg-surface">
                  {group.items.map((item) => item.type === 'folder'
                    ? folderRows(item, group, 0)
                    : linkRow(item, group, 0))}
                  {!group.items.length && (
                    <p className="flex min-h-11 items-center px-3.5 text-[13.5px] text-muted-foreground">
                      该分组暂无链接
                    </p>
                  )}
                </div>
              </NavContextMenu>
            )}
          </section>
        )
      })}
    </div>
  )
}
