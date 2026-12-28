'use client'
import { ChevronDown, GripVertical, LayoutGrid } from 'lucide-react'
import { useState } from 'react'
import { useDroppable } from '@dnd-kit/react'
import type { NavGroup, NavItem } from '@/api/types'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import { canManage } from '@/utils/permissions'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Hint } from '@/components/common/hint'
import LinkCard from './LinkCard'
import FolderCard from './FolderCard'
import SortableWrap from './SortableWrap'
import NavContextMenu from './NavContextMenu'
import { collectFolderLinks } from '@/utils/folder-tree'

export interface GroupSectionProps {
  group: NavGroup
  editMode?: boolean
  dropTargetId?: string
  pinnedIds?: Set<string>
  handleRef?: (el: Element | null) => void
  onEdit: (item: NavItem) => void
  onRemove: (item: NavItem) => void
  onHide: (item: NavItem) => void
  onEditChild: (item: NavItem) => void
  onRemoveChild: (item: NavItem) => void
  onHideChild: (item: NavItem) => void
  onEjectChild: (folder: NavItem, item: NavItem) => void
  onAddItem: (group: NavGroup) => void
  onAddSubfolder: (folder: NavItem, group: NavGroup) => void
  onAddFolderLink: (folder: NavItem, group: NavGroup) => void
  onEditGroup: (group: NavGroup) => void
  onRemoveGroup: (group: NavGroup) => void
  onHideGroup: (group: NavGroup) => void
  onTogglePin: (item: NavItem) => void
}

/** 分组全部标签数：直属链接 + 各层文件夹内链接（去重），文件夹本身不算 */
export function countGroupTags(group: NavGroup): number {
  const ids = new Set<string>()
  for (const item of group.items) {
    if (item.type === 'folder') collectFolderLinks(item).forEach((c) => ids.add(c.id))
    else ids.add(item.id)
  }
  return ids.size
}

/** 分组图标：有自定义图标显示图片（加载失败回退），没有显示默认 LayoutGrid 图标 */
function GroupIcon({ icon }: { icon?: string }) {
  const [failed, setFailed] = useState(false)
  if (icon && !failed)
    return <img src={icon} alt="" data-group-icon onError={() => setFailed(true)}
      className="size-[22px] shrink-0 rounded-md object-cover" />
  return (
    <span aria-hidden data-group-icon-default
      className="grid size-[22px] shrink-0 place-items-center rounded-md bg-surface-2 text-muted-foreground">
      <LayoutGrid size={14} />
    </span>
  )
}

export default function GroupSection(props: GroupSectionProps) {
  const { group, editMode = false, dropTargetId = '', pinnedIds = new Set(), handleRef } = props
  const layout = useSettingsStore((s) => s.layout)
  const collapsedIds = useSettingsStore((s) => s.collapsedGroupIds)
  const toggleGroupCollapsed = useSettingsStore((s) => s.toggleGroupCollapsed)
  // 编辑时强制展开，折叠状态保留、退出恢复；搜索不联动内容区
  const collapsed = !editMode && collapsedIds.includes(Number(group.id))
  const user = useAuthStore((s) => s.user)
  const groupManageable = canManage(group, user)
  const manageable = (item: NavItem) => canManage(item, user)
  // 空分组/网格空白处也可放下（低优先级，卡片碰撞优先）
  const { ref: gridRef } = useDroppable({
    id: `group-drop-${group.id}`,
    accept: 'nav-card',
    collisionPriority: 1,
    data: { kind: 'group-drop', groupId: group.id },
  })
  const childIds = (item: NavItem) => new Set(collectFolderLinks(item).filter(manageable).map((c) => c.id))
  // auto-rows 固定行高：单链接卡与文件夹卡严格同宽同高
  const gridCls = layout === 'compact'
    ? 'auto-rows-[88px] grid-cols-[repeat(auto-fill,minmax(190px,1fr))] max-sm:auto-rows-[92px] max-sm:grid-cols-4 max-sm:gap-2'
    : layout === 'list'
      ? 'auto-rows-[84px] grid-cols-1 gap-2 max-sm:auto-rows-16'
      : 'auto-rows-[84px] grid-cols-[repeat(auto-fill,minmax(236px,1fr))] max-sm:auto-rows-[104px] max-sm:grid-cols-3 max-sm:gap-2'

  return (
    <section className="mt-[30px] scroll-mt-[104px] max-sm:mt-4">
      <NavContextMenu target={{ kind: 'group', group }}>
      <div className="relative mb-3.5 flex h-[38px] flex-nowrap items-center gap-2.5">
        <h2 className="flex h-[38px] min-w-0 shrink-0 items-center gap-2 text-[17px] leading-[38px] tracking-[-.01em]">
          <Hint label="拖动调整分组顺序">
            <Button type="button" variant="ghost" ref={handleRef}
              disabled={!(editMode && groupManageable)}
              data-group-handle={group.id}
              aria-label="拖动调整分组顺序"
              className={`group-handle -mr-1 -ml-1.5 h-[38px] w-[26px] shrink-0 touch-none rounded-[10px] px-0 text-faint hover:bg-transparent hover:text-brand active:cursor-grabbing ${editMode && groupManageable ? 'cursor-grab' : 'invisible pointer-events-none'}`}>
              <GripVertical size={16} />
            </Button>
          </Hint>
          <GroupIcon icon={group.icon} />
          <span data-no-i18n>{group.name}</span>
          <span data-group-count={group.id} className="rounded-full border border-border px-[9px] py-px text-[12.5px] font-normal text-faint">
            {countGroupTags(group)}
          </span>
          <Hint label={collapsed ? '展开分组' : '折叠分组'}>
            <Button type="button" size="icon" variant="ghost" data-group-collapse={group.id}
              aria-expanded={!collapsed} aria-label={collapsed ? '展开分组' : '折叠分组'}
              className="hit-44 -ml-1 size-[30px] shrink-0 rounded-full text-faint hover:text-foreground"
              onClick={() => toggleGroupCollapsed(Number(group.id))}>
              <ChevronDown size={17} className={`transition-transform duration-200 ${collapsed ? '-rotate-90' : ''}`} />
            </Button>
          </Hint>
          {editMode && (
            <Badge variant="outline" className="rounded-full font-normal text-muted-foreground">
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
      {!collapsed && (<>
      <NavContextMenu target={{ kind: 'blank-group', group }}>
      <div ref={gridRef} data-group-grid={group.id} className={`grid gap-2.5 ${gridCls}`}>
        {group.items.map((item, idx) => (
          <SortableWrap key={item.id} id={item.id} index={idx} group={group.id} type="nav-card"
            disabledDrag={!editMode || !manageable(item)}>
            <NavContextMenu target={{ kind: 'card', item, group }}>
            {item.type === 'folder' ? (
              <FolderCard item={item} group={group} editMode={editMode} manageable={manageable(item)}
                dragState={item.id === dropTargetId ? 'target' : ''}
                manageableChildIds={childIds(item)}
                onEdit={props.onEdit} onRemove={props.onRemove} onHide={props.onHide}
                onEditChild={props.onEditChild} onRemoveChild={props.onRemoveChild}
                onHideChild={props.onHideChild} onEjectChild={props.onEjectChild}
                onAddSubfolder={(folder) => props.onAddSubfolder(folder, group)}
                onAddLink={(folder) => props.onAddFolderLink(folder, group)} />
            ) : (
              <LinkCard item={item} editMode={editMode} manageable={manageable(item)}
                pinned={pinnedIds.has(item.id)}
                dragState={item.id === dropTargetId ? 'target' : ''}
                onEdit={props.onEdit} onRemove={props.onRemove} onHide={props.onHide}
                onTogglePin={props.onTogglePin} />
            )}
            </NavContextMenu>
          </SortableWrap>
        ))}
      </div>
      </NavContextMenu>
      {!group.items.length && !editMode && (
        <p className="text-[13.5px] text-muted-foreground">该分组暂无链接</p>
      )}
      </>)}
    </section>
  )
}
