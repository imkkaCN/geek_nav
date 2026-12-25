// 关闭弹窗/抽屉后焦点回触发元素：受控弹窗无 Trigger，Radix 默认落到 body。
// 全局记录最近一次在弹窗外聚焦/按下可交互元素的目标，Content 关闭时用它恢复。
let lastOutside: HTMLElement | null = null
let installed = false

function install() {
  if (installed || typeof document === 'undefined') return
  installed = true
  const record = (e: Event) => {
    const t = e.target as HTMLElement | null
    if (!t || t === document.body) return
    if (t.closest?.('[data-slot="dialog-content"],[data-slot="sheet-content"]')) return
    const el = (t.closest?.('button,a,input,select,textarea,[tabindex],[role="button"]') as HTMLElement | null) || t
    lastOutside = el
  }
  document.addEventListener('focusin', record, true)
  document.addEventListener('pointerdown', record, true)
}

install()

export function captureTrigger(): HTMLElement | null {
  install()
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body
    && !active.closest?.('[data-slot="dialog-content"],[data-slot="sheet-content"]'))
    return active
  return lastOutside
}

export function getLastOutside(): HTMLElement | null { install(); return lastOutside }
