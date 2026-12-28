'use client'
// 页脚：名称/介绍/链接/版权由管理员在管理员面板编辑（site-meta）；
// 最底部 GeekNav（开源）与作者主页链接为署名，暂不开放删除修改。
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { apiFetch } from '@/api/client'
import { useT } from '@/lib/i18n'
import { useSettingsStore } from '@/stores/settings'
import SiteLogo from '@/components/common/SiteLogo'
import { useAuthStore } from '@/stores/auth'
import { nezhaApi } from '@/api/nezha'

const linkCls = 'inline-flex min-h-11 items-center text-[13.5px] whitespace-nowrap text-muted-foreground hover:text-foreground hover:underline hover:underline-offset-4'

function parseLinks(raw: string): Array<{ label: string; href: string }> {
  return raw.split('\n').map((line) => line.trim()).filter(Boolean).flatMap((line) => {
    const i = line.indexOf('|')
    if (i < 1) return []
    const label = line.slice(0, i).trim()
    const href = line.slice(i + 1).trim()
    return label && /^https?:\/\//.test(href) ? [{ label, href }] : []
  })
}

/** 页脚服务状态徽章：只显示当前登录用户自己的（用户隔离），点进个人 /status/<slug>。 */
function StatusBadge() {
  const user = useAuthStore((s) => s.user)
  const [badge, setBadge] = useState<{ overall: string; label: string; total: number; slug: string } | null>(null)
  useEffect(() => {
    let alive = true
    if (!user) { setBadge(null); return }
    nezhaApi.statusSlug()
      .then((slug) => apiFetch<{ overall: string; label: string; total: number }>(`/status/${encodeURIComponent(slug)}/badge`)
        .then((b) => { if (alive && b.total > 0) setBadge({ ...b, slug }) }))
      .catch(() => undefined)
    return () => { alive = false }
  }, [user?.id])
  if (!badge) return null
  const dot = badge.overall === 'up' ? 'bg-ok' : badge.overall === 'partial' ? 'bg-warn'
    : badge.overall === 'down' ? 'bg-bad' : 'bg-unknown'
  return (
    <Link to={`/status/${badge.slug}`} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap text-faint hover:text-foreground hover:underline hover:underline-offset-4">
      <span aria-hidden className="relative flex size-2">
        <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 ${dot}`} />
        <span className={`relative inline-flex size-2 rounded-full ${dot}`} />
      </span>{badge.label}
    </Link>
  )
}

export default function AppFooter() {
  const t = useT()
  const footerName = useSettingsStore((s) => s.footerName)
  const footerIntro = useSettingsStore((s) => s.footerIntro)
  const footerLinks = useSettingsStore((s) => s.footerLinks)
  const footerCopyright = useSettingsStore((s) => s.footerCopyright)
  const icpBeian = useSettingsStore((s) => s.icpBeian)
  const policeBeian = useSettingsStore((s) => s.policeBeian)
  const contactEmail = useSettingsStore((s) => s.contactEmail)
  const contactUrl = useSettingsStore((s) => s.contactUrl)
  const links = parseLinks(footerLinks)
  const year = new Date().getFullYear()
  return (
    <footer className="mx-auto mt-[72px] w-full max-w-[1120px] border-t border-border px-5 pt-[34px] pb-[calc(8px+env(safe-area-inset-bottom))] max-md:mt-14 max-md:px-3.5">
      <div className="grid grid-cols-[1.3fr_1fr] gap-7 max-md:grid-cols-1 max-md:gap-[22px]">
        <div className="flex items-start gap-3">
          <SiteLogo className="size-[42px] shrink-0 object-contain" />
          <div>
            <div className="font-bold">{footerName || '极客导航 GeekNav'}</div>
            <p className="mt-0.5 max-w-[300px] text-[13.5px] text-muted-foreground">
              {footerIntro || t('footerIntro')}
            </p>
          </div>
        </div>
        {links.length > 0 && (
          <nav aria-label={t('otherSites')}>
            <div className="flex flex-wrap content-start gap-x-[18px] gap-y-1.5">
              {links.map((s) => (
                <a key={`${s.label}-${s.href}`} href={s.href} target="_blank" rel="noopener" className={linkCls}>{s.label}</a>
              ))}
            </div>
          </nav>
        )}
      </div>
      <div className={`mt-7 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border pt-[18px] text-[12.5px] text-faint md:grid ${icpBeian || policeBeian ? 'md:grid-cols-[auto_auto_auto] md:justify-between' : 'md:grid-cols-[1fr_auto]'}`}>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 md:flex-nowrap md:justify-self-start">
          <span className="inline-flex min-h-11 items-center whitespace-nowrap">{footerCopyright || `© ${year} GeekNav`}</span>
          <span className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap">
            Powered by
            <a href="https://github.com/imkkaCN/geek_nav" target="_blank" rel="noopener"
              className="inline-flex min-h-11 items-center gap-0.5 whitespace-nowrap hover:text-foreground hover:underline hover:underline-offset-4">
              GeekNav<ExternalLink size={12} aria-hidden="true" />
            </a>
          </span>
          <a href="https://imkka.cn" target="_blank" rel="noopener"
            className="inline-flex min-h-11 items-center gap-0.5 whitespace-nowrap hover:text-foreground hover:underline hover:underline-offset-4">
            作者主页<ExternalLink size={12} aria-hidden="true" />
          </a>
          <StatusBadge />
        </div>
        <nav aria-label={t('legal')} className={`flex flex-wrap items-center gap-x-3.5 gap-y-1 md:flex-nowrap ${icpBeian || policeBeian ? 'md:justify-self-center' : 'ml-auto md:justify-self-end'}`}>
          <Link to="/privacy" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline hover:underline-offset-4">{t('privacy')}</Link>
          <Link to="/terms" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline hover:underline-offset-4">{t('terms')}</Link>
          <Link to="/disclaimer" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline hover:underline-offset-4">{t('disclaimer')}</Link>
          {contactEmail && (
            <a href={`mailto:${contactEmail}`} className="inline-flex min-h-11 items-center hover:text-foreground hover:underline hover:underline-offset-4">{t('contact')}</a>
          )}
          {contactUrl && (
            <a href={contactUrl} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-0.5 hover:text-foreground hover:underline hover:underline-offset-4">
              {contactEmail ? t('contactUrl') : t('contact')}<ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </nav>
        {(icpBeian || policeBeian) && (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 md:flex-nowrap md:justify-self-end">
            {icpBeian && (
              <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener"
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap hover:text-foreground hover:underline hover:underline-offset-4">
                <ShieldCheck size={13} aria-hidden="true" />{icpBeian}<ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
            {policeBeian && (
              <a href="https://beian.mps.gov.cn/" target="_blank" rel="noopener"
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap hover:text-foreground hover:underline hover:underline-offset-4">
                <ShieldCheck size={13} aria-hidden="true" />{policeBeian}<ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </div>
    </footer>
  )
}
