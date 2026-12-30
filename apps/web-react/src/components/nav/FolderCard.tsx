'use client'
import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, EyeOff, Folder as FolderIcon, FolderPlus, Link2, Pencil, X } from 'lucide-react'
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
import { canManage } from '@/utils/permissions'
import { collectFolderLinks, countFolderLinks, countSubFolders } from '@/utils/folder-tree'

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
  /** 文件夹视图内新建子文件夹 / 在当前文件夹添加链接（编辑模式） */
  onAddSubfolder?: (folder: NavItem, group?: NavGroup) => void
  onAddLink?: (folder: NavItem, group?: NavGroup) => void
  /** 挂载即打开弹框并定位到该子文件夹路径（搜索结果打开文件夹用）；undefined 不自动开 */
  autoOpenPathIds?: string[]
  /** 弹框关闭后回调（搜索侧卸载临时挂载的 FolderCard） */
  onDialogClose?: () => void
}

const badgeBtn = 'size-[22px] bg-transparent text-muted-foreground hover:bg-transparent hover:text-foreground [&_svg]:size-3'

export default function FolderCard({
  item, group, editMode = false, manageable = false, dragState = '',
  manageableChildIds = new Set(),
  onEdit, onRemove, onHide, onEditChild, onRemoveChild, onHideChild, onEjectChild,
  onAddSubfolder, onAddLink, autoOpenPathIds, onDialogClose,
}: FolderCardProps) {
  const layout = useSettingsStore((s) => s.homeView === 'compact' || s.homeView === 'list' ? s.homeView : 'comfortable')
  const [open, setOpen] = useState(!!autoOpenPathIds)
  // 打开动画 A 重做（iOS 式从卡片放大）：
  // 根源修复：① 关掉 animate-ui 自带翻转/模糊动画（transition 0），只留这一套 WAAPI，
  // 不再双动画叠加（旧版打开偏位、关闭先缩回再播退出翻转 = 跳动）；
  // ② 最终位置按布局尺寸+视口数学计算，不量被初始 transform 污染的 rect；
  // ③ 缩放下限 0.52 + 内容延迟淡入，缩放中不看拉伸模糊的内容，只看玻璃壳长大。
  const cardRectRef = useRef<DOMRect | null>(null)
  const closingRef = useRef(false)
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const freshCardRect = () => {
    // 搜索临时挂载的隐藏卡与首页真卡同 id：取第一个有尺寸的（真卡），都没有再用记录值
    for (const el of document.querySelectorAll<HTMLElement>(`[data-card-id="${item.id}"]`)) {
      const r = el.getBoundingClientRect()
      if (r.width > 0) return r
    }
    return cardRectRef.current
  }
  const flipTransform = (el: HTMLElement) => {
    const c = freshCardRect()
    if (!c || !c.width) return null
    const w = el.offsetWidth
    const h = el.offsetHeight
    if (!w || !h) return null
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const mobile = window.matchMedia('(max-width: 767px)').matches
    // 最终中心：PC 居中；手机底部 sheet（bottom:0, left:50%）
    const fx = vw / 2
    const fy = mobile ? vh - h / 2 : vh / 2
    const scale = Math.min(0.9, Math.max(0.52, c.width / w))
    const dx = (c.left + c.width / 2) - fx
    const dy = (c.top + c.height / 2) - fy
    return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${scale.toFixed(3)})`
  }
  const fadeParts = (el: HTMLElement, show: boolean) => {
    const parts = el.querySelectorAll<HTMLElement>('[data-folder-dialog-body], [data-slot="dialog-close"]')
    parts.forEach((part) => {
      part.animate(
        show
          ? [{ opacity: 0 }, { opacity: 0, offset: 0.38 }, { opacity: 1 }]
          : [{ opacity: 1 }, { opacity: 0 }],
        { duration: show ? 300 : 130, easing: 'ease-out', fill: show ? 'backwards' : 'forwards' },
      )
    })
  }
  useLayoutEffect(() => {
    if (!open || reducedMotion()) return
    const el = document.querySelector<HTMLElement>('[data-folder-dialog]')
    const from = el && flipTransform(el)
    if (!el || !from) return
    el.style.transformOrigin = 'center center'
    el.style.willChange = 'transform, opacity'
    fadeParts(el, true)
    const anim = el.animate([
      { transform: from, opacity: 0.55 },
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
    ], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' })
    anim.finished.catch(() => {}).finally(() => { el.style.willChange = '' })
    return () => anim.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const closeWithFlip = () => {
    const el = document.querySelector<HTMLElement>('[data-folder-dialog]')
    const to = el && !reducedMotion() && flipTransform(el)
    if (!el || !to || closingRef.current) { setOpen(false); setPathIds([]); onDialogClose?.(); return }
    closingRef.current = true
    el.style.transformOrigin = 'center center'
    el.style.willChange = 'transform, opacity'
    el.style.pointerEvents = 'none'
    fadeParts(el, false)
    const anim = el.animate([
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
      { transform: to, opacity: 0 },
    ], { duration: 220, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' })
    anim.finished.catch(() => {}).finally(() => {
      closingRef.current = false
      setOpen(false); setPathIds([]); onDialogClose?.()
    })
  }
  const user = useAuthStore((s) => s.user)
  // 公共资源：普通用户不可改删、只能个人隐藏；管理员可维护也可隐藏自己的视图
  const showHide = editMode && !!user && item.visibility === 'public'
  // 与单链接卡同尺寸：外层尺寸由网格行高决定（GroupSection auto-rows），卡片撑满
  const layoutCls = layout === 'compact'
    ? 'h-full w-full gap-2.5 p-3 max-sm:px-[7px] max-sm:pt-2 max-sm:pb-2'
    : layout === 'list'
      ? 'h-full w-full px-3.5 py-2 max-sm:flex-row max-sm:justify-start max-sm:px-3 max-sm:text-left'
      : 'h-full w-full p-2 max-sm:p-2.5 max-sm:text-left'
  // 宽松 B（iOS 文件夹风）：手机 3×3 图标组居中成簇放大，名称居中（宽松/紧凑不显示数量，数量只在文件夹视图）；PC 预览撑满卡高
  const previewCls = layout === 'compact'
    ? 'size-14 rounded-[13px] p-1 max-sm:size-[52px]'
    : layout === 'list'
      ? 'size-11 rounded-[12px] p-1 max-sm:size-10'
      : 'size-[68px] rounded-[15px] p-[5px] max-sm:size-14 max-sm:rounded-[13px] max-sm:p-1'

  // 文件夹视图导航栈（存 id 路径，数据刷新后按 id 重新解析节点，不拿旧对象）
  const [pathIds, setPathIds] = useState<string[]>(autoOpenPathIds ?? [])
  const resolvePath = (): NavItem[] => {
    const nodes: NavItem[] = [item]
    let cur = item
    for (const id of pathIds) {
      const next = cur.folders.find((f) => f.id === id)
      if (!next) break
      nodes.push(next); cur = next
    }
    return nodes
  }
  const path = resolvePath()
  const current = path[path.length - 1]
  const currentManageable = canManage(current, user)
  const totalLinks = countFolderLinks(item)
  const totalSubs = countSubFolders(item)
  const previewLinks = collectFolderLinks(item).slice(0, 9)

  return (
    <div className="h-full min-w-0" data-manageable={manageable ? 1 : 0}>
      <Button type="button" variant="ghost" data-card-id={item.id} data-card-type="folder" data-group-id={item.groupId}
        onClick={(e) => { cardRectRef.current = e.currentTarget.getBoundingClientRect(); setPathIds([]); setOpen(true) }} onDragStart={(e) => e.preventDefault()}
        aria-label={`文件夹 ${item.title}，${totalLinks} 个链接，${totalSubs} 个子文件夹`}
        className={`folder-card nav-card-surface relative flex w-full min-w-0 cursor-pointer items-center justify-start gap-[13px] overflow-hidden rounded-[var(--radius)] text-left font-normal whitespace-normal text-foreground transition-[translate,transform,border-color] duration-150 select-none [-webkit-touch-callout:none] hover:-translate-y-0.5 hover:border-border-strong hover:bg-transparent ${layout === 'compact' ? 'max-sm:flex-col max-sm:items-center max-sm:justify-center max-sm:gap-[7px] max-sm:rounded-[18px]' : 'max-sm:flex-row max-sm:items-center max-sm:justify-start max-sm:gap-2.5 max-sm:rounded-[var(--radius)]'} ${layout !== 'list' && !editMode ? 'folder-card-bare' : ''} ${layoutCls} ${editMode ? 'editing-card hover:translate-y-0' : ''} ${dragState === 'placeholder' ? 'drag-placeholder' : ''} ${dragState === 'target' ? 'drop-target' : ''}`}>
        {/* 3×3 预览：1-9 个统一三列三行，不足留空位保持对齐；图标默认灰度、hover 恢复彩色 */}
        <span className={`folder-preview grid shrink-0 grid-cols-3 grid-rows-3 gap-[3px] overflow-hidden border border-border bg-surface-2 ${previewCls}`}>
          {previewLinks.length || item.folders.length ? (
            Array.from({ length: 9 }, (_, i) => {
              const c = previewLinks[i]
              return (
                <span key={c?.id ?? `empty-${i}`} className="relative grid min-h-0 min-w-0 place-items-center overflow-hidden rounded-[5px] text-faint">
                  {c ? <ItemIcon title={c.title} icon={c.icon} url={c.url} fill />
                    : i === previewLinks.length && item.folders.length ? <FolderIcon className="size-3.5" /> : null}
                </span>
              )
            })
          ) : (
            <span className="col-span-full row-span-full grid place-items-center text-[12.5px] text-faint">空</span>
          )}
        </span>
        <span className={`flex min-w-0 flex-1 flex-col gap-0.5 ${layout === 'compact' ? 'max-sm:w-full' : 'max-sm:w-auto'}`}>
          <span className={`flex w-full min-w-0 items-baseline gap-2 ${layout === 'compact' ? 'max-sm:justify-center' : ''}`}>
            <span data-no-i18n className={`min-w-0 flex-1 truncate font-semibold max-sm:text-[14px] ${layout === 'list' ? 'text-[14.5px]' : layout === 'compact' ? 'text-[15px] max-sm:flex-none' : 'text-[15px]'}`}>
              {item.title}
            </span>
            {/* 数量只在列表视图显示；宽松/紧凑只留图标组+名称（文件夹视图的数量在 FolderListView） */}
            {layout === 'list' && (
              <span aria-hidden className="shrink-0 text-[13px] text-faint tabular-nums">{totalLinks}</span>
            )}
          </span>
          <span data-no-i18n className={`max-w-full truncate text-muted-foreground ${layout === 'list' ? 'text-[12.5px]' : layout === 'compact' ? 'text-[13px] max-sm:hidden' : 'text-[13px]'}`}>
            {item.description || (totalSubs ? `${totalSubs} 个子文件夹` : '文件夹')}
          </span>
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

      <Dialog open={open} onOpenChange={(o) => { if (o) setOpen(true); else closeWithFlip() }}>
        <DialogContent closeOnOutside data-folder-dialog transition={{ duration: 0 }} exitTransition={{ duration: 0 }} className="max-h-[84dvh] overflow-y-auto rounded-[22px] p-5 sm:max-w-[640px] max-sm:p-4"
          aria-label={current.title}>
          <div data-folder-dialog-body className="grid min-w-0 gap-4">
          {/* 面包屑：分组 / 根文件夹 / … / 当前文件夹，点任意一层返回 */}
          <nav aria-label="文件夹路径" className="flex min-w-0 flex-wrap items-center gap-1 text-[13px] text-muted-foreground">
            {group && <span data-no-i18n className="truncate">{group.name}</span>}
            {path.map((node, i) => (
              <span key={node.id} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="size-3.5 shrink-0 text-faint" />
                <Button type="button" variant="ghost" size="sm" data-folder-crumb={node.id}
                  aria-current={i === path.length - 1 ? 'page' : undefined}
                  className={`h-7 max-w-[180px] truncate px-1.5 text-[13px] ${i === path.length - 1 ? 'font-semibold text-foreground' : ''}`}
                  onClick={() => setPathIds(path.slice(1, i + 1).map((n) => n.id))}>
                  <span data-no-i18n className="truncate">{node.title}</span>
                </Button>
              </span>
            ))}
          </nav>
          <DialogTitle data-no-i18n className="text-[17px]">{current.title}</DialogTitle>
          <DialogDescription className="text-[13.5px]">
            {current.description
              || `${countFolderLinks(current)} 个链接${countSubFolders(current) ? ` · ${countSubFolders(current)} 个子文件夹` : ''}`}
            {editMode ? '；编辑模式可新建子文件夹、添加链接、拖动排序' : ''}
          </DialogDescription>
          {editMode && currentManageable && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" data-add-subfolder
                onClick={() => onAddSubfolder?.(current, group)}>
                <FolderPlus />新建子文件夹
              </Button>
              <Button type="button" size="sm" variant="outline" data-add-folder-link
                onClick={() => onAddLink?.(current, group)}>
                <Link2 />添加链接
              </Button>
              <Button type="button" size="sm" variant="ghost"
                onClick={() => onEdit?.(current)}>
                <Pencil />编辑此文件夹
              </Button>
            </div>
          )}
          {current.folders.length || current.children.length ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2.5 max-sm:grid-cols-4 max-sm:gap-2">
              {current.folders.map((sub) => {
                const subManageable = canManage(sub, user)
                const subLinks = countFolderLinks(sub)
                return (
                  <div key={sub.id} className="relative">
                    <Button type="button" variant="ghost" data-subfolder-id={sub.id}
                      aria-label={`子文件夹 ${sub.title}，${subLinks} 个链接`}
                      onClick={() => setPathIds([...path.slice(1).map((n) => n.id), sub.id])}
                      className="nav-card-surface inner-tile flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[var(--radius)] px-2 py-3 text-center font-normal whitespace-normal text-foreground">
                      <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FolderIcon className="size-5" /></span>
                      <span data-no-i18n className="w-full truncate text-[13.5px] font-medium">{sub.title}</span>
                      <span className="text-[12px] text-faint">
                        {subLinks} 个链接{countSubFolders(sub) ? ` · ${countSubFolders(sub)} 个文件夹` : ''}
                      </span>
                    </Button>
                    {editMode && subManageable && (
                      <span className="edit-badge absolute top-1 right-1 z-[2] flex gap-[2px]">
                        <Hint label="编辑子文件夹">
                          <Button type="button" variant="ghost" size="icon-xs" className={badgeBtn} aria-label="编辑子文件夹"
                            onClick={(e) => { e.stopPropagation(); onEdit?.(sub) }}>
                            <Pencil strokeWidth={2.2} />
                          </Button>
                        </Hint>
                        <Hint label="解散子文件夹（链接与下级文件夹保留）">
                          <Button type="button" variant="ghost" size="icon-xs" className={`${badgeBtn} hover:text-bad`} aria-label="解散子文件夹"
                            onClick={(e) => { e.stopPropagation(); onRemove?.(sub) }}>
                            <X strokeWidth={2.4} />
                          </Button>
                        </Hint>
                      </span>
                    )}
                  </div>
                )
              })}
              {current.children.map((c, idx) => (
                <SortableWrap key={c.id} id={`child-${c.id}`} index={idx}
                  group={`folder-${current.id}`} type="folder-child"
                  disabledDrag={!editMode || !canManage(c, user)}>
                  <NavContextMenu target={group ? { kind: 'child', item: c, folder: current, group } : { kind: 'blank-page' }}>
                  <LinkCard item={c} inFolder editMode={editMode}
                    manageable={canManage(c, user)}
                    onEdit={onEditChild} onRemove={onRemoveChild} onHide={onHideChild}
                    onEject={(child) => onEjectChild?.(current, child)} />
                  </NavContextMenu>
                </SortableWrap>
              ))}
            </div>
          ) : (
            <p className="py-3 text-[13.5px] text-muted-foreground">
              这是空文件夹。{editMode && currentManageable
                ? '点上方「新建子文件夹」或「添加链接」往里放内容。'
                : '进入编辑模式后可往里添加子文件夹或链接。'}
            </p>
          )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
