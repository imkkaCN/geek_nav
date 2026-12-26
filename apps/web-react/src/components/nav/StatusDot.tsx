'use client'
import type { ItemStatus } from '@/api/types'
import { Hint } from '@/components/common/hint'

const labels: Record<ItemStatus, string> = { online: '在线', offline: '离线', unknown: '状态未知' }
const colors: Record<ItemStatus, string> = {
  online: 'bg-ok shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_22%,transparent)]',
  offline: 'bg-bad',
  unknown: 'bg-[var(--unknown)]',
}

export default function StatusDot({ status }: { status: ItemStatus }) {
  return (
    <Hint label={labels[status]}>
      <span role="img" aria-label={labels[status]}
        className={`block size-2 shrink-0 rounded-full ${colors[status]}`} />
    </Hint>
  )
}
