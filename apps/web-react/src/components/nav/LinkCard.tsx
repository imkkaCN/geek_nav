'use client'
import { ArrowUpFromLine, EyeOff, Pencil, Pin, X } from 'lucide-react'
import type { NavItem } from '@/api/types'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import ItemIcon from './ItemIcon'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import StatusDot from './StatusDot'

export interface LinkCardProps {
  item: NavItem
  editMode?: boolean
  /** 可改删（私有 owner / 公共管理员）；false 且公共时角标为个人隐藏 */
  manageable?: boolean
  dragState?: '' | 'placeholder' | 'target'
  /** 文件夹内子项：不参与主页拖拽 */
  inFolder?: boolean
  pinned?: boolean
  onEdit?: (item: NavItem) => void
  onRemove?: (item: NavItem) => void
  onHide?: (item: NavItem) => void
  onEject?: (item: NavItem) => void
  onTogglePin?: (item: NavItem) => void
}

const badgeBtn = 'size-[22px] bg-transparent text-muted-foreground hover:bg-transparent hover:text-foreground [&_svg]:size-3'

export default function LinkCard({
  item, editMode = false, manageable = false, dragState = '', inFolder = false, pinned = false,
  onEdit, onRemove, onHide, onEject, onTogglePin,
}: LinkCardProps) {
  const homeView = useSettingsStore((s) => s.homeView)
  const layout = homeView === 'compact' || homeView === 'list' ? homeView : 'comfortable'
  const linkMode = useSettingsStore((s) => s.linkMode)
  const href = linkMode === 'lan' ? item.lanUrl || item.url : item.url || item.lanUrl || ''
  const user = useAuthStore((s) => s.user)
  // 公共资源：普通用户不可改删、只能个人隐藏；管理员可维护也可隐藏自己的视图
  const showHide = editMode && !!user && item.visibility === 'public'
  let host = ''
  try { host = new URL(item.url || item.lanUrl || '').host } catch { /* 无 host */ }

  // 与文件夹卡同尺寸：外层尺寸由网格行高决定（GroupSection auto-rows），卡片撑满
  const layoutCls = inFolder
    ? 'h-[98px] flex-col justify-center gap-[7px] rounded-2xl px-1.5 pt-2.5 pb-2 text-center max-sm:h-[92px] max-sm:flex-col'
    : layout === 'compact'
    ? 'h-full w-full p-3 max-sm:px-[5px] max-sm:py-2 max-sm:gap-1.5'
    : layout === 'list'
      ? 'h-full w-full px-3.5 py-2 max-sm:flex-row max-sm:justify-start max-sm:px-3 max-sm:py-2 max-sm:text-left max-sm:gap-3'
      : 'h-full w-full p-[13px] max-sm:p-3'
  return (
    <a href={editMode ? undefined : href} target="_blank" rel="noopener"
      data-card-id={inFolder ? undefined : item.id}
      data-card-type={inFolder ? undefined : 'link'}
      data-group-id={inFolder ? undefined : item.groupId}
      data-folder-child-id={inFolder ? item.id : undefined}
      data-manageable={manageable ? 1 : 0}
      onClick={(e) => { if (editMode) e.preventDefault() }}
      onDragStart={(e) => e.preventDefault()}
      className={`nav-card-surface relative flex min-w-0 items-center gap-[11px] overflow-hidden transition-[translate,transform,border-color,background] duration-150 select-none [-webkit-touch-callout:none] hover:-translate-y-0.5 hover:border-brand/55 hover:bg-card-hover ${inFolder || layout === 'compact' ? 'max-sm:flex-col max-sm:justify-center max-sm:gap-[7px] max-sm:rounded-[18px] max-sm:text-center' : 'max-sm:flex-row max-sm:justify-start max-sm:gap-2.5 max-sm:rounded-[var(--radius)] max-sm:text-left'} ${inFolder ? 'inner-tile hover:translate-y-0' : ''} ${homeView === 'folder' && !inFolder && !editMode ? 'link-card-no-border' : ''} ${layoutCls} ${editMode ? 'editing-card hover:translate-y-0' : ''} ${dragState === 'placeholder' ? 'drag-placeholder' : ''} ${dragState === 'target' ? 'drop-target' : ''}`}>
      <ItemIcon title={item.title} icon={item.icon} url={item.url} size={layout === 'compact' || layout === 'list' ? 38 : 46} />
      <span className={`flex min-w-0 flex-col gap-0.5 ${inFolder || layout === 'compact' ? 'max-sm:w-full max-sm:items-center' : 'max-sm:min-w-0 max-sm:flex-1 max-sm:items-start'}`}>
        <span className={`flex min-w-0 items-center gap-2 max-sm:max-w-full ${inFolder || layout === 'compact' ? 'max-sm:justify-center' : 'max-sm:justify-start'}`}>
          <span data-no-i18n className={inFolder
            ? 'max-w-full truncate text-[12px] leading-[1.25] font-normal max-sm:text-[11.5px]'
            : `truncate text-[15px] font-[650] max-sm:text-[13.5px] max-sm:leading-[1.3] ${layout === 'compact' ? 'max-sm:whitespace-normal max-sm:[display:-webkit-box] max-sm:[-webkit-box-orient:vertical] max-sm:[-webkit-line-clamp:2] max-sm:[word-break:break-all]' : 'max-sm:block max-sm:truncate max-sm:whitespace-nowrap'}`}>
            {item.title}
          </span>
          {item.lanUrl && !editMode && !inFolder && (
            <Hint label={linkMode === 'lan' ? '内网优先：点击打开内网地址' : '外网优先：点击打开外网地址'}>
              <span className="shrink-0 rounded-full border border-brand/45 px-[7px] text-[12.5px] leading-[18px] text-brand max-sm:hidden">
                {linkMode === 'lan' ? '内网' : '外网'}
              </span>
            </Hint>
          )}
        </span>
        {!inFolder && (item.description || host) && (
          <span data-no-i18n className={`mt-px max-w-full truncate text-[13.5px] text-muted-foreground ${layout === 'compact' ? 'max-sm:hidden' : ''}`}>
            {item.description || host}
          </span>
        )}
      </span>
      {!editMode && !inFolder && (
        <span className="absolute top-2.5 right-2.5"><StatusDot status={item.status} /></span>
      )}
      {editMode && (manageable || showHide || inFolder) && (
        <span className="edit-badge absolute top-1.5 right-1.5 z-[2] flex gap-1">
          {!inFolder && (
            <Hint label={pinned ? '取消置顶' : '置顶'}>
              <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label={pinned ? '取消置顶' : '置顶'}
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onTogglePin?.(item) }}>
                <Pin strokeWidth={2.2} fill={pinned ? 'currentColor' : 'none'} />
              </Button>
            </Hint>
          )}
          {inFolder && manageable && (
            <Hint label="移出文件夹">
              <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label="移出文件夹"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEject?.(item) }}>
                <ArrowUpFromLine strokeWidth={2.2} />
              </Button>
            </Hint>
          )}
          {manageable && (
            <Hint label="编辑">
              <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label="编辑"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit?.(item) }}>
                <Pencil strokeWidth={2.2} />
              </Button>
            </Hint>
          )}
          {showHide && (
            <Hint label="隐藏（只影响自己）">
              <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label="隐藏（只影响自己）"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onHide?.(item) }}>
                <EyeOff strokeWidth={2.2} />
              </Button>
            </Hint>
          )}
          {manageable && (
            <Hint label="删除">
              <Button type="button" variant="ghost" size="icon-xs" className={`${badgeBtn} hover:text-bad`} aria-label="删除"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onRemove?.(item) }}>
                <X strokeWidth={2.4} />
              </Button>
            </Hint>
          )}
        </span>
      )}
    </a>
  )
}
