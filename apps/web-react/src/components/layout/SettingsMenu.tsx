'use client'
import { X } from 'lucide-react'
import {
  useSettingsStore, type FeatureKey, type LayoutMode, type ThemeMode, type WallpaperKind,
} from '@/stores/settings'
import { useIsLoggedIn } from '@/stores/auth'
import * as personalApi from '@/api/personal'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { LOCALES, useT } from '@/lib/i18n'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import type { LocaleMode } from '@/stores/settings'

const featureLabels: Record<FeatureKey, string> = {
  docker: 'Docker', monitor: '监控', prompts: '提示词', skills: 'Skill', notes: '备忘', todos: '待办', terminal: '终端',
}
const wallpapers: Array<{ v: WallpaperKind; l: string; dot: string }> = [
  { v: 'aurora', l: '极光', dot: 'linear-gradient(135deg,#6C4CF1,#22d3ee)' },
  { v: 'none', l: '无', dot: '#3f3f46' },
  { v: 'grid', l: '网格', dot: 'repeating-linear-gradient(45deg,#6C4CF1 0 2px,#1c1c22 2px 5px)' },
  { v: 'sunset', l: '晚霞', dot: 'linear-gradient(135deg,#f97316,#db2777)' },
  { v: 'ocean', l: '海洋', dot: 'linear-gradient(135deg,#0e7490,#22d3ee)' },
]

/** 设置齿轮面板：选中只高亮不打勾（设计标准）；功能开关用 shadcn Switch（animate-ui motion） */
export default function SettingsMenu({ onClose }: { onClose: () => void }) {
  const s = useSettingsStore()
  const t = useT()
  const isLoggedIn = useIsLoggedIn()

  async function toggle(key: FeatureKey) {
    try {
      await s.toggleFeature(key, isLoggedIn)
      toast(`${featureLabels[key]}${useSettingsStore.getState().features[key] ? t('featureOn') : t('featureOff')}`)
    } catch (e) { toast(errMsg(e, '功能开关保存失败'), 'error') }
  }
  async function uploadWallpaper(file: File | undefined) {
    if (!file) return
    try {
      const { wallpaperUrl } = await personalApi.uploadWallpaper(file)
      s.setWallpaper('custom', wallpaperUrl)
      toast('壁纸已更新')
    } catch (err) { toast(errMsg(err, '壁纸上传失败'), 'error') }
  }

  const optCls = (on: boolean) =>
    `inline-flex min-h-[33px] flex-1 basis-auto cursor-pointer items-center justify-center rounded-md border px-[11px] py-1.5 text-center text-[12.5px] ${
      on
        ? 'border-foreground bg-foreground font-semibold text-background'
        : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground'
    }`
  const groupCls = 'mb-[7px] rounded-md border border-border px-3 py-[11px]'
  const titleCls = 'mb-0.5 text-[13.5px] font-bold'
  const h4Cls = 'mx-1 mt-2 mb-[5px] text-[12.5px] font-semibold tracking-[.06em] text-faint'
  const optsCls = 'flex flex-wrap gap-1'

  return (
    <div role="menu" aria-label={t('settings')}
      className="absolute top-[calc(100%+14px)] right-[-6px] z-[60] max-h-[calc(100dvh-100px)] w-[min(356px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-3.5 text-left shadow-[var(--shadow),var(--inner-hl)] backdrop-blur-xl backdrop-saturate-150 animate-in fade-in-0 slide-in-from-top-1 duration-150 max-sm:right-[-52px]">
      <div className="mb-[9px] flex items-center justify-between">
        <b className="text-[15px]">{t('settings')}</b>
        <Button type="button" variant="outline" size="icon" aria-label={t('closeSettings')} onClick={onClose}
          className="size-[34px] shrink-0">
          <X size={20} />
        </Button>
      </div>
      <Accordion type="multiple" defaultValue={[]} data-settings-accordion>
      <AccordionItem value="appearance" className={groupCls}>
        <AccordionTrigger className={titleCls + ' py-1'}>{t('appearance')}</AccordionTrigger>
        <AccordionContent className="pb-1">
        <h4 className={h4Cls}>{t('theme')}</h4>
        <div className={optsCls}>
          {([{ v: 'system', l: t('system') }, { v: 'dark', l: t('dark') }, { v: 'light', l: t('light') }] as Array<{ v: ThemeMode; l: string }>).map((t) => (
            <button key={t.v} type="button" aria-pressed={s.theme === t.v}
              className={optCls(s.theme === t.v)} onClick={() => s.update({ theme: t.v })}>{t.l}</button>
          ))}
        </div>
        <h4 className={h4Cls}>{t('language')}</h4>
        <div className={optsCls}>
          {([{ v: 'system', l: t('system') }, ...LOCALES.map((l) => ({ v: l.v, l: l.label, flag: l.flag }))] as Array<{ v: LocaleMode; l: string; flag?: string }>).map((o) => (
            <button key={o.v} type="button" data-no-i18n aria-pressed={s.locale === o.v}
              className={optCls(s.locale === o.v)} onClick={() => s.update({ locale: o.v })}>
              {o.flag && (
                <img src={`/flags/${o.flag}.svg`} alt="" aria-hidden width={18} height={14} loading="lazy"
                  className="mr-1.5 h-[14px] w-[18px] shrink-0 rounded-[3px] border border-black/15 object-cover" />
              )}{o.l}
            </button>
          ))}
        </div>
        <h4 className={h4Cls}>{t('wallpaper')}{isLoggedIn ? '' : t('loginSync')}</h4>
        <div className={optsCls}>
          {wallpapers.map((t) => (
            <button key={t.v} type="button" aria-pressed={s.wallpaper === t.v}
              className={optCls(s.wallpaper === t.v)} onClick={() => s.setWallpaper(t.v)}>
              <span aria-hidden className="mr-1.5 inline-block size-3.5 shrink-0 rounded-[4px] border border-border-strong"
                style={{ background: t.dot }} />{t.l}
            </button>
          ))}
          {isLoggedIn && (
            <label className={optCls(s.wallpaper === 'custom')}>
              <span aria-hidden className="mr-1.5 inline-block size-3.5 shrink-0 rounded-[4px] border border-border-strong"
                style={{ background: 'conic-gradient(#f97316,#db2777,#6C4CF1,#22d3ee,#f97316)' }} />自定义
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
                onChange={(e) => { void uploadWallpaper(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          )}
        </div>
        <h4 className={h4Cls}>{t('layout')}</h4>
        <div className={optsCls}>
          {([{ v: 'comfortable', l: t('comfortable') }, { v: 'compact', l: t('compact') }, { v: 'list', l: t('list') }] as Array<{ v: LayoutMode; l: string }>).map((t) => (
            <button key={t.v} type="button" aria-pressed={s.layout === t.v}
              className={optCls(s.layout === t.v)} onClick={() => s.update({ layout: t.v })}>{t.l}</button>
          ))}
        </div>
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="link" className={groupCls}>
        <AccordionTrigger className={titleCls + ' py-1'}>{t('linkDetect')}</AccordionTrigger>
        <AccordionContent className="pb-1">
        <div className={optsCls}>
          <button type="button" aria-pressed={s.linkMode === 'lan'}
            className={optCls(s.linkMode === 'lan')} onClick={() => s.update({ linkMode: 'lan' })}>{t('lanFirst')}</button>
          <button type="button" aria-pressed={s.linkMode === 'wan'}
            className={optCls(s.linkMode === 'wan')} onClick={() => s.update({ linkMode: 'wan' })}>{t('wanFirst')}</button>
        </div>
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="features" className={groupCls}>
        <AccordionTrigger className={titleCls + ' py-1'}>{t('featureMenu')}{isLoggedIn ? '' : t('loginSync')}</AccordionTrigger>
        <AccordionContent className="pb-1">
        {(Object.entries(featureLabels) as Array<[FeatureKey, string]>).map(([key, label]) => (
          <div key={key} className="flex min-h-[37px] w-full items-center px-1 py-1 text-[13.5px]">
            <label htmlFor={`feature-${key}`} className="flex-1 cursor-pointer">{label}</label>
            <Switch id={`feature-${key}`} checked={s.features[key]}
              aria-label={`${label}功能`} onCheckedChange={() => void toggle(key)} />
          </div>
        ))}
        </AccordionContent>
      </AccordionItem>
      </Accordion>
    </div>
  )
}
