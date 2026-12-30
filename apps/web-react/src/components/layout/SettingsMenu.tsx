'use client'
import { useEffect, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import {
  useSettingsStore, type FeatureKey, type LayoutMode, type ThemeMode, type WallpaperKind,
} from '@/stores/settings'
import { useIsLoggedIn } from '@/stores/auth'
import * as personalApi from '@/api/personal'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { Button } from '@/components/ui/button'
import { useTourStore } from '@/stores/tour'
import { LOCALES, resolveLocale, useT } from '@/lib/i18n'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Label } from '@/components/ui/label'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { LocaleMode } from '@/stores/settings'

const featureLabels: Record<FeatureKey, string> = {
  docker: 'Docker', monitor: '监控', prompts: '提示词', skills: 'Skill', notes: '知识库', todos: '待办', terminal: '终端',
}
const wallpapers: Array<{ v: WallpaperKind; l: string; dot: string }> = [
  { v: 'aurora', l: '极光', dot: 'linear-gradient(135deg,#6C4CF1,#22d3ee)' },
  { v: 'none', l: '无', dot: '#3f3f46' },
  { v: 'grid', l: '网格', dot: 'repeating-linear-gradient(45deg,#6C4CF1 0 2px,#1c1c22 2px 5px)' },
  { v: 'sunset', l: '晚霞', dot: 'linear-gradient(135deg,#f97316,#db2777)' },
  { v: 'ocean', l: '海洋', dot: 'linear-gradient(135deg,#0e7490,#22d3ee)' },
]

/** 紧凑行：左标签、右控件（设计图 modal-settings） */
function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[40px] items-center justify-between gap-3">
      <span className="shrink-0 text-[13.5px]">{label}</span>
      {children}
    </div>
  )
}

function Seg<T extends string>({ value, options, onChange, label }: {
  value: T
  options: Array<{ v: T; l: string }>
  onChange: (v: T) => void
  label: string
}) {
  return (
    <ToggleGroup type="single" value={value} spacing={0} aria-label={label}
      className="rounded-[10px] border border-border bg-surface/70 p-[3px]"
      onValueChange={(v) => { if (v) onChange(v as T) }}>
      {options.map((o) => (
        <ToggleGroupItem key={o.v} value={o.v}
          className="h-[29px] min-h-0 rounded-[7px] border-0 px-3.5 text-[13px] shadow-none data-[state=on]:font-semibold">
          {o.l}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** 开关 chip：名称 + 小开关，网格排布不通铺 */
function SwitchChip({ label, checked, onToggle }: {
  label: string
  checked: boolean
  onToggle: () => void
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onToggle}
      className={`flex h-[34px] items-center justify-between gap-1 rounded-[9px] border px-2 text-[12px] whitespace-nowrap transition-colors ${
        checked
          ? 'border-border-strong bg-surface-2 text-foreground'
          : 'border-border text-faint hover:text-muted-foreground'
      }`}>
      <span className="truncate">{label}</span>
      <span aria-hidden
        className={`relative h-4 w-6 shrink-0 rounded-[5px] transition-colors ${checked ? 'bg-foreground' : 'bg-input'}`}>
        <span className={`absolute top-[2px] left-[2px] size-3 rounded-[3.5px] transition-transform ${
          checked ? 'translate-x-[10px] bg-background' : 'translate-x-0 bg-foreground/70'
        }`} />
      </span>
    </button>
  )
}

function Flag({ code }: { code: string }) {
  return (
    <img src={`/flags/${code}.svg`} alt="" aria-hidden width={18} height={14} loading="lazy"
      className="h-[14px] w-[18px] shrink-0 rounded-[3px] border border-black/15 object-cover" />
  )
}

const pickerBtnCls = 'flex min-h-[35px] items-center gap-1.5 rounded-[9px] px-2 text-[13px] text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground'
const menuItemCls = 'flex min-h-[36px] items-center gap-2 rounded-[8px] px-2.5 text-[13px]'

/** 设置齿轮面板：紧凑行式（设计图 modal-settings），四组全展开，选择类收进下拉，开关网格 chip */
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

  // 「跟随」显示当前解析结果（跟随·深色/浅色），系统切换时实时更新，避免以为没生效
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => setSystemDark(mq.matches)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const curLocale = LOCALES.find((l) => l.v === resolveLocale(s.locale))
  const curWallpaper = wallpapers.find((w) => w.v === s.wallpaper)
  const sectionCls = 'border-t border-border/70 pt-2.5 mt-1.5 first:border-t-0 first:pt-0 first:mt-0'
  const titleCls = 'py-1 text-[13.5px] font-medium'

  return (
    <div aria-label={t('settings')} className="text-left">
      <div className="flex items-center justify-between border-b border-border/70 pb-2">
        <b className="text-[15px]">{t('settings')}</b>
        <Button type="button" variant="ghost" size="icon" aria-label={t('closeSettings')} onClick={onClose}
          className="-mr-1.5 size-8 shrink-0 text-muted-foreground hover:text-foreground">
          <X size={17} />
        </Button>
      </div>

      <section className={sectionCls}>
        <h3 className={titleCls}>{t('appearance')}</h3>
        <Row label={t('theme')}>
          <Seg label={t('theme')} value={s.theme}
            options={[{ v: 'system', l: `跟随·${systemDark ? t('dark') : t('light')}` }, { v: 'dark', l: t('dark') }, { v: 'light', l: t('light') }] as Array<{ v: ThemeMode; l: string }>}
            onChange={(v) => s.update({ theme: v })} />
        </Row>
        <Row label={t('language')}>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className={pickerBtnCls} aria-label={t('language')}>
                {curLocale && <><Flag code={curLocale.flag} /><span data-no-i18n>{curLocale.label}</span></>}
                <ChevronRight size={14} className="text-faint" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={4} className="min-w-[168px] backdrop-blur-xl">
              <DropdownMenuItem className={menuItemCls} onSelect={() => s.update({ locale: 'system' })}>
                <span className="w-[18px]" />{t('system')}
                {s.locale === 'system' && <span className="ml-auto size-1.5 rounded-full bg-foreground" />}
              </DropdownMenuItem>
              {LOCALES.map((l) => (
                <DropdownMenuItem key={l.v} className={menuItemCls} data-no-i18n
                  onSelect={() => s.update({ locale: l.v as LocaleMode })}>
                  <Flag code={l.flag} />{l.label}
                  {s.locale === l.v && <span className="ml-auto size-1.5 rounded-full bg-foreground" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <Row label={<>{t('wallpaper')}{!isLoggedIn && <span className="text-[11px] text-faint">{t('loginSync')}</span>}</>}>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className={pickerBtnCls} aria-label={t('wallpaper')}>
                {curWallpaper
                  ? <><span aria-hidden className="size-3.5 shrink-0 rounded-[4px] border border-border-strong" style={{ background: curWallpaper.dot }} />{curWallpaper.l}</>
                  : t('custom')}
                <ChevronRight size={14} className="text-faint" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={4} className="min-w-[148px] backdrop-blur-xl">
              {wallpapers.map((w) => (
                <DropdownMenuItem key={w.v} className={menuItemCls}
                  onSelect={() => s.setWallpaper(w.v)}>
                  <span aria-hidden className="size-3.5 shrink-0 rounded-[4px] border border-border-strong" style={{ background: w.dot }} />
                  {w.l}
                  {s.wallpaper === w.v && <span className="ml-auto size-1.5 rounded-full bg-foreground" />}
                </DropdownMenuItem>
              ))}
              {isLoggedIn && (
                <DropdownMenuItem asChild className={menuItemCls}
                  onSelect={(e) => e.preventDefault()}>
                  <Label className="cursor-pointer font-normal">
                    <span aria-hidden className="size-3.5 shrink-0 rounded-[4px] border border-border-strong"
                      style={{ background: 'conic-gradient(#f97316,#db2777,#6C4CF1,#22d3ee,#f97316)' }} />
                    自定义
                    {s.wallpaper === 'custom' && <span className="ml-auto size-1.5 rounded-full bg-foreground" />}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
                      onChange={(e) => { void uploadWallpaper(e.target.files?.[0]); e.target.value = '' }} />
                  </Label>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <Row label={t('layout')}>
          <Seg label={t('layout')} value={s.layout}
            options={[{ v: 'comfortable', l: t('comfortable') }, { v: 'compact', l: t('compact') }, { v: 'list', l: t('list') }] as Array<{ v: LayoutMode; l: string }>}
            onChange={(v) => s.update({ layout: v })} />
        </Row>
      </section>

      <section className={sectionCls}>
        <h3 className={titleCls}>{t('linkDetect')}</h3>
        <Row label="地址优先">
          <Seg label={t('linkDetect')} value={s.linkMode}
            options={[{ v: 'lan', l: '内网' }, { v: 'wan', l: '外网' }]}
            onChange={(v) => s.update({ linkMode: v })} />
        </Row>
      </section>

      <section className={sectionCls}>
        <h3 className={titleCls}>{t('homeSections')}</h3>
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {([['greeting', t('heroGreeting')], ['subtitle', t('heroSubtitle')], ['hitokoto', t('heroHitokoto')]] as const).map(([key, label]) => (
            <SwitchChip key={key} label={label} checked={s.homeHero[key]}
              onToggle={() => s.update({ homeHero: { ...s.homeHero, [key]: !s.homeHero[key] } })} />
          ))}
          {([['pins', t('pinned')], ['recent', '最近'], ['frequent', '最常']] as const).map(([key, label]) => (
            <SwitchChip key={key} label={label} checked={s.homeSections[key]}
              onToggle={() => s.update({ homeSections: { ...s.homeSections, [key]: !s.homeSections[key] } })} />
          ))}
        </div>
      </section>

      <section className={sectionCls}>
        <h3 className={titleCls}>{t('featureMenu')}{!isLoggedIn && <span className="text-[11px] font-normal text-faint">{t('loginSync')}</span>}</h3>
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {(Object.entries(featureLabels) as Array<[FeatureKey, string]>).map(([key, label]) => (
            <SwitchChip key={key} label={label} checked={s.features[key]}
              onToggle={() => void toggle(key)} />
          ))}
        </div>
      </section>

      <Button type="button" variant="outline" className="mt-3 min-h-9 w-full text-[13px]"
        onClick={() => { onClose(); useTourStore.getState().start() }}>
        重新查看功能引导
      </Button>
    </div>
  )
}
