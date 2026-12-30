'use client'
import { useEffect, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import {
  matchPreset, useSettingsStore, type FeatureKey, type PresetName, type ThemeMode, type WallpaperKind,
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
type RetroColor = 'mustard' | 'gray' | 'cream' | 'blue' | 'red' | 'purple' | 'green' | 'orange'
const retroColors: Array<{ v: RetroColor; l: string; dot: string }> = [
  { v: 'mustard', l: '芥末黄', dot: '#b3940f' },
  { v: 'gray', l: '深灰', dot: '#3f3f46' },
  { v: 'cream', l: '米白', dot: '#ede8da' },
  { v: 'blue', l: '蓝', dot: '#2563eb' },
  { v: 'red', l: '红', dot: '#dc2626' },
  { v: 'purple', l: '紫', dot: '#7c3aed' },
  { v: 'green', l: '绿', dot: '#059669' },
  { v: 'orange', l: '橙', dot: '#ea580c' },
]
/** 壁纸预览块：迷你渐变/图案示意，不用纯文字下拉 */
const wallpapers: Array<{ v: WallpaperKind; l: string; preview: string }> = [
  { v: 'aurora', l: '极光', preview: 'radial-gradient(circle at 20% 0%,#6C4CF1,transparent 65%),radial-gradient(circle at 85% 10%,#22d3ee,transparent 60%),#14101f' },
  { v: 'retro-mustard', l: '复古像素', preview: 'radial-gradient(rgba(70,55,0,.55) 22%,transparent 24%) 0 0/7px 7px,#b3940f' },
  { v: 'rays', l: '流光', preview: 'repeating-conic-gradient(from -90deg at 50% -20%,rgba(124,92,255,.75) 0 8deg,transparent 8deg 20deg,rgba(34,211,238,.6) 20deg 26deg,transparent 26deg 38deg),#171233' },
  { v: 'waves', l: '波浪', preview: 'radial-gradient(ellipse 90% 55% at 50% 118%,#0284c7 55%,transparent 56%),radial-gradient(ellipse 90% 55% at 15% 108%,rgba(56,189,248,.7) 55%,transparent 56%),linear-gradient(180deg,#0a2438,#0d3049)' },
  { v: 'peaks', l: '山峦', preview: 'linear-gradient(160deg,transparent 55%,rgba(109,40,217,.85) 56%),linear-gradient(20deg,transparent 60%,rgba(168,85,247,.6) 61%),linear-gradient(180deg,#241243,#31185a)' },
  { v: 'sunset', l: '晚霞', preview: 'radial-gradient(circle at 20% 0%,#f97316,transparent 65%),radial-gradient(circle at 85% 10%,#db2777,transparent 60%),#1f1016' },
  { v: 'ocean', l: '海洋', preview: 'radial-gradient(circle at 20% 0%,#0e7490,transparent 65%),radial-gradient(circle at 85% 10%,#22d3ee,transparent 60%),#081820' },
  { v: 'grid', l: '网格', preview: 'repeating-linear-gradient(0deg,rgba(255,255,255,.28) 0 1px,transparent 1px 8px),repeating-linear-gradient(90deg,rgba(255,255,255,.28) 0 1px,transparent 1px 8px),#17171c' },
  { v: 'none', l: '无', preview: 'linear-gradient(135deg,#26262c,#101013)' },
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
  const isRetro = s.wallpaper.startsWith('retro-')
  const retroColor = (isRetro ? s.wallpaper.slice(6) : 'mustard') as RetroColor
  const currentPreset = matchPreset(s)
  async function applyPreset(name: PresetName) {
    const labels: Record<PresetName, string> = {
      pure: t('presetPure'), content: t('presetContent'), full: t('presetFull'), default: t('presetDefault'),
    }
    try {
      await s.applyPreset(name, isLoggedIn)
      toast(name === 'default' ? labels.default : `${t('presetApplied')}${labels[name]}`)
    } catch (e) { toast(errMsg(e, '预设保存失败'), 'error') }
  }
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
        <div className="flex items-center justify-between">
          <h3 className={titleCls}>{t('preset')}</h3>
          <button type="button" className="text-[11.5px] text-faint transition-colors hover:text-foreground"
            onClick={() => void applyPreset('default')}>{t('presetDefault')}</button>
        </div>
        <div className="grid grid-cols-3 gap-1.5 py-1" role="radiogroup" aria-label={t('preset')}>
          {([
            ['pure', t('presetPure'), t('presetPureDesc')],
            ['content', t('presetContent'), t('presetContentDesc')],
            ['full', t('presetFull'), t('presetFullDesc')],
          ] as Array<[PresetName, string, string]>).map(([name, label, desc]) => {
            const active = currentPreset === name
            return (
              <button key={name} type="button" role="radio" aria-checked={active}
                onClick={() => void applyPreset(name)}
                className={`rounded-[10px] border px-2 py-2 text-left transition-colors ${
                  active ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-surface/70 hover:border-border-strong'}`}>
                <span className="block text-[13px] font-semibold leading-tight">{label}</span>
                <span className={`mt-1 block text-[10.5px] leading-snug ${active ? 'text-background/70' : 'text-faint'}`}>{desc}</span>
              </button>
            )
          })}
        </div>
      </section>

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
        <div className="py-1">
          <div className="flex min-h-[32px] items-center text-[13.5px]">
            {t('wallpaper')}{!isLoggedIn && <span className="text-[11px] text-faint">{t('loginSync')}</span>}
          </div>
          <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={t('wallpaper')}>
            {wallpapers.map((w) => {
              const active = w.v === 'retro-mustard' ? isRetro : s.wallpaper === w.v
              return (
                <button key={w.v} type="button" role="radio" aria-checked={active}
                  onClick={() => s.setWallpaper(w.v === 'retro-mustard' ? `retro-${retroColor}` as WallpaperKind : w.v)}
                  className="group text-center">
                  <span aria-hidden style={{ background: w.preview }}
                    className={`block h-10 rounded-[8px] border transition-shadow ${active ? 'border-foreground ring-2 ring-foreground/70' : 'border-border-strong group-hover:border-foreground/50'}`} />
                  <span className={`mt-1 block text-[11px] leading-tight ${active ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{w.l}</span>
                </button>
              )
            })}
            {isLoggedIn && (
              <Label className="group cursor-pointer text-center font-normal">
                <span aria-hidden
                  style={{ background: 'conic-gradient(#f97316,#db2777,#6C4CF1,#22d3ee,#f97316)' }}
                  className={`block h-10 rounded-[8px] border transition-shadow ${s.wallpaper === 'custom' ? 'border-foreground ring-2 ring-foreground/70' : 'border-border-strong group-hover:border-foreground/50'}`} />
                <span className={`mt-1 block text-[11px] leading-tight ${s.wallpaper === 'custom' ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>自定义</span>
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
                  onChange={(e) => { void uploadWallpaper(e.target.files?.[0]); e.target.value = '' }} />
              </Label>
            )}
          </div>
          {isRetro && (
            <div className="mt-2 flex items-center gap-1.5" role="radiogroup" aria-label="复古像素颜色">
              {retroColors.map((c) => (
                <button key={c.v} type="button" role="radio" aria-checked={retroColor === c.v} title={c.l} aria-label={c.l}
                  onClick={() => s.setWallpaper(`retro-${c.v}` as WallpaperKind)}
                  style={{ background: c.dot }}
                  className={`size-6 rounded-[7px] border transition-shadow ${retroColor === c.v ? 'border-foreground ring-2 ring-foreground/70' : 'border-border-strong hover:border-foreground/50'}`} />
              ))}
            </div>
          )}
        </div>
        <Row label={t('autoHideHeader')}>
          <button type="button" role="switch" aria-checked={s.autoHideHeader} aria-label={t('autoHideHeader')}
            onClick={() => s.update({ autoHideHeader: !s.autoHideHeader })}
            className={`relative h-6 w-10 shrink-0 rounded-[7px] transition-colors ${s.autoHideHeader ? 'bg-foreground' : 'bg-input'}`}>
            <span aria-hidden className={`absolute top-[3px] left-[3px] size-[18px] rounded-[5px] transition-transform ${
              s.autoHideHeader ? 'translate-x-4 bg-background' : 'translate-x-0 bg-foreground/70'}`} />
          </button>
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
          <SwitchChip label={t('search')} checked={s.showSearch}
            onToggle={() => s.update({ showSearch: !s.showSearch })} />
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
