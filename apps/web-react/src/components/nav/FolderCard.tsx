'use client'
import { useState } from 'react'
import { EyeOff, Pencil, X } from 'lucide-react'
import type { NavGroup, NavItem } from '@/api/types'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import ItemIcon from './ItemIcon'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import LinkCard from './LinkCard'
import SortableWrap from './SortableWrap'
import NavContextMenu from './NavContextMenu'

export interface FolderCardProps {
  item: NavItem
  group?: NavGroup
  editMode?: boolean
  manageable?: boolean
  dragState?: '' | 'placeholder' | 'target'
  manageableChildIds?: Set<string>
  onEdit?: (item: NavItem) => void
  onRemove?: (item: NavItem) => void
  onHide?: (item: NavItem) => void
  onEditChild?: (item: NavItem) => void
  onRemoveChild?: (item: NavItem) => void
  onHideChild?: (item: NavItem) => void
  onEjectChild?: (folder: NavItem, item: NavItem) => void
}

const badgeBtn = 'size-[22px] bg-transparent text-muted-foreground hover:bg-transparent hover:text-foreground [&_svg]:size-3'

export default function FolderCard({
  item, group, editMode = false, manageable = false, dragState = '',
  manageableChildIds = new Set(),
  onEdit, onRemove, onHide, onEditChild, onRemoveChild, onHideChild, onEjectChild,
}: FolderCardProps) {
  const layout = useSettingsStore((s) => s.layout)
  const [open, setOpen] = useState(false)
  const user = useAuthStore((s) => s.user)
  // 公共资源：普通用户不可改删、只能个人隐藏；管理员可维护也可隐藏自己的视图
  const showHide = editMode && !!user && item.visibility === 'public'
  // 与单链接卡同尺寸：外层尺寸由网格行高决定（GroupSection auto-rows），卡片撑满
  const layoutCls = layout === 'compact'
    ? 'h-full w-full gap-2.5 p-3'
    : layout === 'list'
      ? 'h-full w-full px-4 py-2.5 max-sm:flex-row max-sm:justify-start max-sm:px-3.5 max-sm:text-left'
      : 'h-full w-full p-[13px] max-sm:px-[7px] max-sm:pt-3 max-sm:pb-2.5'
  const previewCls = layout === 'compact'
    ? 'size-12 rounded-[13px] p-1 max-sm:size-[52px]'
    : layout === 'list'
      ? 'size-14 rounded-[15px] p-[5px] max-sm:size-11'
      : 'size-14 rounded-[15px] p-[5px] max-sm:size-[60px] max-sm:rounded-2xl'

  return (
    <div className="h-full min-w-0" data-manageable={manageable ? 1 : 0}>
      <Button type="button" variant="ghost" data-card-id={item.id} data-card-type="folder" data-group-id={item.groupId}
        onClick={() => setOpen(true)} onDragStart={(e) => e.preventDefault()}
        aria-label={`文件夹 ${item.title}，${item.children.length} 个链接`}
        className={`nav-card-surface relative flex w-full min-w-0 cursor-pointer items-center justify-start gap-[11px] overflow-hidden rounded-[var(--radius)] text-left font-normal whitespace-normal text-foreground transition-[transform,border-color] duration-150 select-none [-webkit-touch-callout:none] hover:-translate-y-0.5 hover:border-border-strong hover:bg-transparent max-sm:flex-col max-sm:justify-center max-sm:gap-[7px] max-sm:rounded-[18px] max-sm:text-center ${layoutCls} ${editMode ? 'editing-card hover:translate-y-0' : ''} ${dragState === 'placeholder' ? 'drag-placeholder' : ''} ${dragState === 'target' ? 'drop-target' : ''}`}>
        {/* 3×3 预览：1-9 个统一三列三行，不足留空位保持对齐 */}
        <span className={`grid shrink-0 grid-cols-3 grid-rows-3 gap-[3px] overflow-hidden border border-border bg-surface-2 ${previewCls}`}>
          {item.children.length ? (
            Array.from({ length: 9 }, (_, i) => {
              const c = item.children[i]
              return (
                <span key={c?.id ?? `empty-${i}`} className="relative min-h-0 min-w-0 overflow-hidden rounded-[5px]">
                  {c && <ItemIcon title={c.title} icon={c.icon} url={c.url} fill />}
                </span>
              )
            })
          ) : (
            <span className="col-span-full row-span-full grid place-items-center text-[12.5px] text-faint">空</span>
          )}
        </span>
        <span className={`flex min-w-0 flex-col gap-0.5 max-sm:w-full max-sm:items-center ${layout === 'list' ? 'max-sm:w-auto max-sm:items-start' : ''}`}>
          <span className="flex min-w-0 items-center gap-1.5 max-sm:justify-center">
            {item.icon && <img src={item.icon} alt="" data-folder-icon
              className="size-[18px] shrink-0 rounded-[5px] object-cover" />}
            <span data-no-i18n className="truncate text-[15px] font-semibold max-sm:max-w-full max-sm:text-[13.5px]">
              {item.title}
            </span>
          </span>
          {item.description && (
            <span data-no-i18n className={`max-w-full truncate text-[13.5px] text-muted-foreground ${layout === 'list' ? '' : 'max-sm:hidden'}`}>
              {item.description}
            </span>
          )}
        </span>
        {editMode && (manageable || showHide) && (
          <span className="edit-badge absolute top-1.5 right-1.5 z-[2] flex gap-[5px]">
            {manageable && (
              <Hint label="编辑文件夹">
                <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label="编辑文件夹"
                  onClick={(e) => { e.stopPropagation(); onEdit?.(item) }}>
                  <Pencil strokeWidth={2.2} />
                </Button>
              </Hint>
            )}
            {showHide && (
              <Hint label="隐藏（只影响自己）">
                <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label="隐藏（只影响自己）"
                  onClick={(e) => { e.stopPropagation(); onHide?.(item) }}>
                  <EyeOff strokeWidth={2.2} />
                </Button>
              </Hint>
            )}
            {manageable && (
              <Hint label="解散文件夹（条目保留）">
                <Button type="button" variant="ghost" size="icon-xs" className={`${badgeBtn} hover:text-bad`} aria-label="解散文件夹"
                  onClick={(e) => { e.stopPropagation(); onRemove?.(item) }}>
                  <X strokeWidth={2.4} />
                </Button>
              </Hint>
            )}
          </span>
        )}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeOnOutside className="max-h-[84dvh] overflow-y-auto rounded-[22px] p-5 sm:max-w-[640px] max-sm:p-4"
          aria-label={item.title}>
          <DialogTitle data-no-i18n className="text-[17px]">{item.title}</DialogTitle>
          <DialogDescription className={editMode || item.description ? 'text-[13.5px]' : 'sr-only'}>
            {editMode
              ? '编辑模式：拖动排序，可编辑、移出或删除文件夹内链接'
              : item.description || `${item.title} 文件夹`}
          </DialogDescription>
          {item.children.length ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2.5 max-sm:grid-cols-4 max-sm:gap-2">
              {item.children.map((c, idx) => (
                <SortableWrap key={c.id} id={`child-${c.id}`} index={idx}
                  group={`folder-${item.id}`} type="folder-child"
                  disabledDrag={!editMode || !manageableChildIds.has(c.id)}>
                  <NavContextMenu target={group ? { kind: 'child', item: c, folder: item, group } : { kind: 'blank-page' }}>
                  <LinkCard item={c} inFolder editMode={editMode}
                    manageable={manageableChildIds.has(c.id)}
                    onEdit={onEditChild} onRemove={onRemoveChild} onHide={onHideChild}
                    onEject={(child) => onEjectChild?.(item, child)} />
                  </NavContextMenu>
                </SortableWrap>
              ))}
            </div>
          ) : (
            <p className="py-3 text-[13.5px] text-muted-foreground">
              文件夹是空的，编辑模式下把链接拖到文件夹卡片上停留即可放入。
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
