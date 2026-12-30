'use client'
import { useSettingsStore } from '@/stores/settings'

/** 站点图标：管理员在管理员面板可改（site-meta iconUrl）；空=默认 GeekNav logo，
 *  随主题切换：透明底，暗色浅图形（logo-dark），浅色深图形（logo-light）。 */
export default function SiteLogo({ className, draggable }: { className?: string; draggable?: boolean }) {
  const siteIcon = useSettingsStore((s) => s.siteIcon)
  if (siteIcon) return <img src={siteIcon} alt="" draggable={draggable} className={className} />
  return (
    <>
      <img src="/logo-light.svg?v=transparent1" alt="" draggable={draggable} data-logo-theme="light" className={`${className ?? ''} dark:hidden`} />
      <img src="/logo-dark.svg?v=transparent1" alt="" draggable={draggable} data-logo-theme="dark" className={`${className ?? ''} hidden dark:block`} />
    </>
  )
}
