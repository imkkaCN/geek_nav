'use client'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpFromLine, Check, Copy, ExternalLink,
  EyeOff, FolderInput, FolderOpen, FolderPlus, Link2, Move, Pencil, Pin, Plus, Trash2,
} from 'lucide-react'
import type { AuthUser, NavGroup, NavItem } from '@/api/types'
import { canManage } from '@/utils/permissions'
import { flattenFolders, folderSubtreeIds } from '@/utils/folder-tree'
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator,
  ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { CopyFeedbackLabel } from '@/components/common/CopyButton'

export type MovePos = 'prev' | 'next' | 'first' | 'last'

/** 主页提供的右键菜单动作集（数据+回调），卡片组件只消费不自带逻辑 */
export interface NavMenuActions {
  user: AuthUser | null
  groups: NavGroup[]
  pinnedIds: Set<string>
  editMode: boolean
  openItem: (item: NavItem) => void
  copyLink: (item: NavItem) => Promise<boolean>
  togglePin: (item: NavItem) => void
  editItem: (item: NavItem) => void
  editGroup: (group: NavGroup) => void
  addItem: (group: NavGroup) => void
  addItemToFolder: (folder: NavItem, group: NavGroup) => void
  addFolder: (group: NavGroup) => void
  addSubfolder: (folder: NavItem, group: NavGroup) => void
  /** 文件夹移动：parent=null 移到分组根层 */
  moveFolderTo: (folder: NavItem, parent: NavItem | null) => void
  addGroup: () => void
  removeItem: (item: NavItem) => void
  folderToGroup: (item: NavItem) => void
  hideItem: (item: NavItem) => void
  removeGroup: (group: NavGroup) => void
  hideGroup: (group: NavGroup) => void
  ejectChild: (folder: NavItem, child: NavItem) => void
  moveCard: (item: NavItem, pos: MovePos) => void
  moveChild: (folder: NavItem, child: NavItem, pos: MovePos) => void
  moveGroup: (group: NavGroup, dir: -1 | 1) => void
  moveToGroup: (item: NavItem, group: NavGroup) => void
  moveIntoFolder: (item: NavItem, folder: NavItem) => void
  createFolderWith: (item: NavItem) => void
  enterEdit: () => void
  exitEdit: () => void
}

export const NavMenuContext = createContext<NavMenuActions | null>(null)

export type NavMenuTarget =
  | { kind: 'card'; item: NavItem; group: NavGroup }
  | { kind: 'child'; item: NavItem; folder: NavItem; group: NavGroup }
  | { kind: 'group'; group: NavGroup }
  | { kind: 'blank-group'; group: NavGroup }
  | { kind: 'blank-page' }

/**
 * PC 右键菜单：仅精细指针（鼠标/触控板）且已登录时启用；
 * 触屏保留长按进编辑、访客保留浏览器原生右键，不拦截。
 */
export default function NavContextMenu({ target, children }: {
  target: NavMenuTarget
  children: ReactNode
}) {
  const actions = useContext(NavMenuContext)
  const [finePointer, setFinePointer] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(pointer: fine)')
    const sync = () => setFinePointer(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  if (!actions || !actions.user || !finePointer) return <>{children}</>
  return (
    <ContextMenu open={open} onOpenChange={setOpen}>
      {/* 卡片组件不转发 props，Trigger 事件须落在一层真实 DOM 上；contents 不占布局 */}
      <ContextMenuTrigger asChild><div className="contents">{children}</div></ContextMenuTrigger>
      <ContextMenuContent aria-label="导航右键菜单">
        <MenuBody target={target} a={actions} onClose={() => setOpen(false)} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

function SortSub({ disabled, onMove }: { disabled?: boolean; onMove: (pos: MovePos) => void }) {
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger disabled={disabled}><Move />排序移动</ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuItem onSelect={() => onMove('prev')}><ArrowLeft />前移一位</ContextMenuItem>
        <ContextMenuItem onSelect={() => onMove('next')}><ArrowRight />后移一位</ContextMenuItem>
        <ContextMenuItem onSelect={() => onMove('first')}><ArrowUp />移到最前</ContextMenuItem>
        <ContextMenuItem onSelect={() => onMove('last')}><ArrowDown />移到最后</ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}

function MenuBody({ target, a, onClose }: {
  target: NavMenuTarget; a: NavMenuActions; onClose: () => void
}) {
  const [linkCopied, setLinkCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(copyTimer.current), [])
  const user = a.user
  const editToggle = a.editMode ? (
    <ContextMenuItem onSelect={a.exitEdit}><Check />完成编辑</ContextMenuItem>
  ) : (
    <ContextMenuItem onSelect={a.enterEdit}><Move />进入编辑（拖拽排序）</ContextMenuItem>
  )

  if (target.kind === 'blank-page') {
    return (
      <>
        <ContextMenuItem onSelect={a.addGroup}><Plus />添加分组</ContextMenuItem>
        {editToggle}
      </>
    )
  }

  if (target.kind === 'group' || target.kind === 'blank-group') {
    const { group } = target
    const manageable = canManage(group, user)
    const gi = a.groups.findIndex((g) => g.id === group.id)
    return (
      <>
        <ContextMenuLabel>{group.name}</ContextMenuLabel>
        {manageable && (
          <>
            <ContextMenuItem onSelect={() => a.addItem(group)}><Link2 />添加链接</ContextMenuItem>
            <ContextMenuItem onSelect={() => a.addFolder(group)}><FolderPlus />新建文件夹</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => a.editGroup(group)}><Pencil />编辑分组</ContextMenuItem>
            <ContextMenuItem disabled={gi <= 0} onSelect={() => a.moveGroup(group, -1)}>
              <ArrowUp />分组上移
            </ContextMenuItem>
            <ContextMenuItem disabled={gi >= a.groups.length - 1} onSelect={() => a.moveGroup(group, 1)}>
              <ArrowDown />分组下移
            </ContextMenuItem>
          </>
        )}
        {group.visibility === 'public' && (
          <ContextMenuItem onSelect={() => a.hideGroup(group)}><EyeOff />隐藏分组（只影响自己）</ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {editToggle}
        {manageable && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={() => a.removeGroup(group)}>
              <Trash2 />删除分组
            </ContextMenuItem>
          </>
        )}
      </>
    )
  }

  const { item, group } = target
  const manageable = canManage(item, user)
  const isFolder = item.type === 'folder'
  const inFolder = target.kind === 'child'
  // 任意层级文件夹（带路径），同组可管理；排除自己子树（防环）与当前所在文件夹
  const excludeIds = isFolder ? folderSubtreeIds(item) : new Set<string>()
  const folders = flattenFolders(a.groups)
    .filter(({ folder, group: fg }) => fg.id === group.id && canManage(folder, user)
      && !excludeIds.has(folder.id)
      && !(target.kind === 'child' && target.folder.id === folder.id))
  const otherGroups = a.groups.filter((g) => g.id !== group.id && canManage(g, user))

  return (
    <>
      <ContextMenuLabel>{item.title}</ContextMenuLabel>
      {!isFolder && (
        <>
          <ContextMenuItem onSelect={() => a.openItem(item)}><ExternalLink />打开链接</ContextMenuItem>
          <ContextMenuItem onSelect={(e) => {
            // 不立刻关菜单：菜单项先动画变「✓ 已复制」，停留片刻再关，不弹 Toast
            e.preventDefault()
            void a.copyLink(item).then((ok) => {
              if (!ok) { onClose(); return }
              setLinkCopied(true)
              clearTimeout(copyTimer.current)
              copyTimer.current = setTimeout(onClose, 900)
            })
          }}>
            {linkCopied ? <Check /> : <Copy />}
            <CopyFeedbackLabel copied={linkCopied} label="复制链接" />
          </ContextMenuItem>
          {!inFolder && (
            <ContextMenuItem onSelect={() => a.togglePin(item)}>
              <Pin />{a.pinnedIds.has(item.id) ? '取消置顶' : '置顶'}
            </ContextMenuItem>
          )}
        </>
      )}
      {isFolder && manageable && (
        <>
          <ContextMenuItem onSelect={() => a.addItemToFolder(item, group)}>
            <Link2 />在此文件夹添加链接
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => a.addSubfolder(item, group)}>
            <FolderPlus />新建子文件夹
          </ContextMenuItem>
        </>
      )}
      {manageable && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => a.editItem(item)}>
            <Pencil />{isFolder ? '编辑文件夹' : '编辑'}
          </ContextMenuItem>
          {!item.parentId && (<SortSub onMove={(pos) =>
            inFolder ? a.moveChild(target.folder, item, pos) : a.moveCard(item, pos)} />)}
          {!inFolder && !item.parentId && otherGroups.length > 0 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger><FolderInput />移到分组</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {otherGroups.map((g) => (
                  <ContextMenuItem key={g.id} onSelect={() => a.moveToGroup(item, g)}>
                    {g.name}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {!isFolder && folders.length > 0 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger><FolderOpen />移入文件夹</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {folders.map(({ folder, path }) => (
                  <ContextMenuItem key={folder.id} onSelect={() => a.moveIntoFolder(item, folder)}>
                    <span data-no-i18n className="min-w-0 truncate">{path.join(' / ')}</span>
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {isFolder && (
            <ContextMenuSub>
              <ContextMenuSubTrigger><FolderInput />移动文件夹到</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuItem disabled={!item.parentId} onSelect={() => a.moveFolderTo(item, null)}>
                  分组根层
                </ContextMenuItem>
                {folders.map(({ folder, path }) => (
                  <ContextMenuItem key={folder.id} disabled={item.parentId === folder.id}
                    onSelect={() => a.moveFolderTo(item, folder)}>
                    <span data-no-i18n className="min-w-0 truncate">{path.join(' / ')}</span>
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {!inFolder && !isFolder && (
            <ContextMenuItem onSelect={() => a.createFolderWith(item)}>
              <FolderPlus />新建文件夹放入此链接
            </ContextMenuItem>
          )}
          {inFolder && (
            <ContextMenuItem onSelect={() => a.ejectChild(target.folder, item)}>
              <ArrowUpFromLine />移出文件夹
            </ContextMenuItem>
          )}
        </>
      )}
      {item.visibility === 'public' && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => a.hideItem(item)}>
            <EyeOff />隐藏（只影响自己）
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      {editToggle}
      {manageable && (
        <>
          <ContextMenuSeparator />
          {isFolder && (
            <ContextMenuItem onSelect={() => a.folderToGroup(item)}>
              <FolderInput />转为分组（子文件夹与书签跟随）
            </ContextMenuItem>
          )}
          <ContextMenuItem variant="destructive" onSelect={() => a.removeItem(item)}>
            <Trash2 />{isFolder ? '解散文件夹' : '删除'}
          </ContextMenuItem>
        </>
      )}
    </>
  )
}
