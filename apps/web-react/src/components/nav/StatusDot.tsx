import type { ItemStatus } from '@/api/types'

const labels: Record<ItemStatus, string> = { online: '在线', offline: '离线', unknown: '状态未知' }
const colors: Record<ItemStatus, string> = {
  online: 'bg-ok shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_22%,transparent)]',
  offline: 'bg-bad',
  unknown: 'bg-[var(--unknown)]',
}

export default function StatusDot({ status }: { status: ItemStatus }) {
  return <span title={labels[status]} aria-label={labels[status]}
    className={`size-2 shrink-0 rounded-full ${colors[status]}`} />
}
