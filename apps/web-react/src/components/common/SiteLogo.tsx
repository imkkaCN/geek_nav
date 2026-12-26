'use client'
import { useSettingsStore } from '@/stores/settings'

/** 站点图标：管理员在管理员面板可改（site-meta iconUrl）；空=默认 GeekNav logo，
 *  随主题切换：暗色黑底白图（logo-dark），浅色白底黑图（logo-light）。 */
export default function SiteLogo({ className, draggable }: { className?: string; draggable?: boolean }) {
  const siteIcon = useSettingsStore((s) => s.siteIcon)
  if (siteIcon) return <img src={siteIcon} alt="" draggable={draggable} className={className} />
  return (
    <>
      <img src="/logo-light.svg?v=geeknav3" alt="" draggable={draggable} data-logo-theme="light" className={`${className ?? ''} dark:hidden`} />
      <img src="/logo-dark.svg?v=geeknav3" alt="" draggable={draggable} data-logo-theme="dark" className={`${className ?? ''} hidden dark:block`} />
    </>
  )
}
