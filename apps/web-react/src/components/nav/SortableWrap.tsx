'use client'
import type { ReactNode } from 'react'
import { useSortable } from '@dnd-kit/react/sortable'
import { OptimisticSortingPlugin } from '@dnd-kit/dom/sortable'

export type SortableKind = 'nav-card' | 'nav-group' | 'folder-child'

/**
 * dnd-kit React useSortable 包装（对齐 Vue 版 SortableWrap）：
 * 手动排序——乐观排序会把停留建夹目标挤走，改由主页 dragMove 按中心穿越移动数据。
 */
export default function SortableWrap({ id, index, group, type, disabledDrag = false, children }: {
  id: string
  index: number
  group: string
  type: SortableKind
  disabledDrag?: boolean
  children: ReactNode | ((handleRef: (el: Element | null) => void) => ReactNode)
}) {
  const { ref, handleRef, isDragging } = useSortable({
    id,
    index,
    group,
    type,
    accept: type,
    disabled: { draggable: disabledDrag, droppable: false },
    // iOS 式弹簧让位：400ms 微过冲，配合主页门控避免频繁重触发
    transition: { duration: 400, easing: 'cubic-bezier(.22,1.15,.36,1)' },
    data: { kind: type },
    plugins: (defaults) => defaults.filter((d) => d !== OptimisticSortingPlugin),
  })
  // 非编辑/不可改时不挂 sortable element：否则 dnd-kit 给包装层 aria-disabled，
  // 内部链接/文件夹按钮会被辅助技术与自动化判为禁用。data-sort-id 保留供指针命中判定。
  if (disabledDrag) {
    return (
      <div className="min-w-0 [&>*]:h-full"
        data-sort-id={type === 'nav-card' ? id : undefined}
        data-group-section={type === 'nav-group' ? id : undefined}>
        {typeof children === 'function' ? children(() => undefined) : children}
      </div>
    )
  }
  return (
    <div ref={ref} className={`min-w-0 [&>*]:h-full ${isDragging ? 'dnd-dragging' : ''}`}
      data-sort-id={type === 'nav-card' ? id : undefined}
      data-group-section={type === 'nav-group' ? id : undefined}>
      {typeof children === 'function' ? children(handleRef) : children}
    </div>
  )
}
