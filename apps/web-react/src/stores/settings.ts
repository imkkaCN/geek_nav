import { create } from 'zustand'
import * as authApi from '@/api/auth'
import * as personalApi from '@/api/personal'
import type { FeatureKey as ApiFeatureKey } from '@/api/auth'
import type { UserPrefs } from '@/api/personal'
import { loadLocalWallpaper } from '@/lib/local-wallpaper'
import { isTourSeenLocal, useTourStore } from '@/stores/tour'

export type ThemeMode = 'dark' | 'light' | 'system'
export type LayoutMode = 'comfortable' | 'compact' | 'list'
/** 主页书签视图四档（唯一入口在首页切换）：宽松/紧凑/列表/文件夹。
 *  layout 字段仅作旧本地/同步数据兼容镜像，不再有 UI 入口、不直接影响渲染。 */
export type HomeView = 'grid' | 'compact' | 'list' | 'folder'
const layoutOf = (v: HomeView, prev: LayoutMode): LayoutMode =>
  v === 'compact' ? 'compact' : v === 'list' ? 'list' : v === 'grid' ? 'comfortable' : prev
const homeViewOf = (l: LayoutMode): HomeView =>
  l === 'compact' ? 'compact' : l === 'list' ? 'list' : 'grid'
export type LinkMode = 'lan' | 'wan'
export type PageView = 'card' | 'list'
export type Locale = 'zh' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de' | 'pt' | 'ru'
export type LocaleMode = 'system' | Locale
const HTML_LANG: Record<Locale, string> = { zh: 'zh-CN', en: 'en', ja: 'ja', ko: 'ko', es: 'es', fr: 'fr', de: 'de', pt: 'pt', ru: 'ru' }
const LOCALE_CODES = Object.keys(HTML_LANG) as Locale[]
/** 跟随系统：按浏览器语言偏好列表（navigator.languages）顺序匹配 9 语言，
 *  只取主语言子标签（en-US→en、zh-TW→zh 简中）；列表无一匹配时英文。
 *  注意 navigator.language 单值在部分浏览器是界面语言，与偏好列表首项可能不一致，故以列表为准。 */
export function systemLocale(): Locale {
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || '']
  for (const pref of prefs) {
    const primary = pref.toLowerCase().split('-')[0] as Locale
    if (LOCALE_CODES.includes(primary)) return primary
  }
  return 'en'
}
export function htmlLang(mode: LocaleMode): string {
  return HTML_LANG[mode === 'system' ? systemLocale() : mode]
}
/** custom-local：访客上传，只存本浏览器 IndexedDB，不入库不同步 */
export type WallpaperKind = UserPrefs['wallpaper'] | 'custom-local'
export type FeatureKey = ApiFeatureKey
export type HomeSectionKey = 'pins' | 'recent' | 'frequent'
export type HomeHeroKey = 'greeting' | 'subtitle' | 'hitokoto'

const KEY = 'geeknav-settings'
const LEGACY_KEY = 'home-nav-settings'
const SITE_META_KEY = 'geeknav-site-meta'
const LEGACY_SITE_META_KEY = 'home-nav-site-meta'
const SITE_META_KEYS = [
  'title', 'iconUrl', 'faviconUrl', 'footerName', 'footerIntro', 'footerLinks',
  'footerCopyright', 'hitokotoEnabled', 'hitokotoApi', 'icpBeian', 'policeBeian',
  'heroSubtitle', 'contactEmail', 'contactUrl',
  'authOidcConfigured', 'authOidcName', 'authGoogleConfigured',
  'authGithubConfigured', 'authEmailConfigured', 'registerEnabled', 'sshCredentialsEnabled',
] as const
type SiteMetaRaw = Partial<Record<(typeof SITE_META_KEYS)[number], string>>
interface SiteMetaCache { savedAt: number; meta: SiteMetaRaw }
function parseSiteMetaCache(raw: string | null): SiteMetaCache | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<SiteMetaCache>
    if (!parsed || typeof parsed !== 'object' || !parsed.meta || typeof parsed.meta !== 'object') return null
    const meta: SiteMetaRaw = {}
    for (const key of SITE_META_KEYS) {
      const value = parsed.meta[key]
      if (typeof value === 'string') meta[key] = value
    }
    return { savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0, meta }
  } catch { return null }
}
/**
 * 首帧站名/图标/页脚预置：服务端把当前 site-meta 注入 index.html，
 * 本地再缓存上次 API 结果。两者按时间取新，避免 CDN 旧 HTML 或旧缓存
 * 让首帧先闪默认「GeekNav」再跳管理员配置的站名。
 */
function loadSiteMetaPreset(): SiteMetaRaw {
  const injected = parseSiteMetaCache(
    document.querySelector<HTMLMetaElement>('meta[name="geeknav-site-meta"]')?.content ?? null)
  let cached: SiteMetaCache | null = null
  try { cached = parseSiteMetaCache(localStorage.getItem(SITE_META_KEY) ?? localStorage.getItem(LEGACY_SITE_META_KEY)) } catch { /* 隐私模式等 */ }
  if (injected && cached) return injected.savedAt >= cached.savedAt ? injected.meta : cached.meta
  return injected?.meta ?? cached?.meta ?? {}
}
function cacheSiteMeta(meta: Record<string, string>) {
  const picked: SiteMetaRaw = {}
  for (const key of SITE_META_KEYS) if (typeof meta[key] === 'string') picked[key] = meta[key]
  try {
    localStorage.setItem(SITE_META_KEY, JSON.stringify({ savedAt: Date.now(), meta: picked } satisfies SiteMetaCache))
  } catch { /* 缓存失败不影响渲染 */ }
}
interface Persisted {
  theme: ThemeMode; layout: LayoutMode; homeView: HomeView; linkMode: LinkMode
  features: Record<FeatureKey, boolean>; engine: string
  wallpaper: WallpaperKind; wallpaperUrl: string | null
  dockerView: PageView; monitorView: PageView; locale: LocaleMode
  collapsedGroupIds: number[]
  homeSections: Record<HomeSectionKey, boolean>
  homeHero: Record<HomeHeroKey, boolean>
  /** 首页搜索框显示（默认开；关后整行隐藏，/ 不触发） */
  showSearch: boolean
  /** 菜单栏自动隐藏（默认关） */
  autoHideHeader: boolean
  /** 顶栏 AI 接入入口显示（默认开；纯享导航预设关） */
  showAiAccess: boolean
  /** 液态玻璃效果（默认开；关=全站实底无折射无模糊，省电） */
  liquidGlass: boolean
}
const defaults: Persisted = {
  theme: 'dark', layout: 'comfortable', homeView: 'grid', linkMode: 'lan', engine: 'google',
  wallpaper: 'aurora', wallpaperUrl: null, dockerView: 'card', monitorView: 'card', locale: 'system', collapsedGroupIds: [],
  features: { docker: true, monitor: true, prompts: true, skills: true, notes: true, todos: true, terminal: false },
  homeSections: { pins: true, recent: true, frequent: true },
  homeHero: { greeting: true, subtitle: true, hitokoto: true },
  showSearch: true, autoHideHeader: false, showAiAccess: true, liquidGlass: true,
}
function load(): Persisted {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY) || '{}') as Partial<Persisted>
    // 旧数据迁移：homeView 只有 grid/folder 时按旧 layout 密度落到四档
    const homeView: HomeView = raw.homeView === 'folder' || raw.homeView === 'compact' || raw.homeView === 'list'
      ? raw.homeView : homeViewOf(raw.layout ?? defaults.layout)
    // locale 只认 system/9 语言，旧版或损坏的存储值回退跟随系统，避免被历史值锁死
    const locale: LocaleMode = raw.locale === 'system' || (raw.locale && LOCALE_CODES.includes(raw.locale))
      ? raw.locale : defaults.locale
    return { ...defaults, ...raw, locale, homeView, layout: layoutOf(homeView, raw.layout ?? defaults.layout), features: { ...defaults.features, ...(raw.features || {}) },
      homeSections: { ...defaults.homeSections, ...(raw.homeSections || {}) },
      homeHero: { ...defaults.homeHero, ...(raw.homeHero || {}) },
      collapsedGroupIds: Array.isArray(raw.collapsedGroupIds)
        ? raw.collapsedGroupIds.filter((n) => Number.isInteger(n) && n > 0) : [] }
  } catch { return defaults }
}

interface SettingsState extends Persisted {
  siteTitle: string
  siteIcon: string
  siteFavicon: string
  footerName: string
  footerIntro: string
  footerLinks: string
  footerCopyright: string
  hitokotoEnabled: boolean
  hitokotoApi: string
  icpBeian: string
  policeBeian: string
  contactEmail: string
  contactUrl: string
  heroSubtitle: string
  /** 登录方式公开开关（服务端注入首帧，点登录零请求；secret 永不注入） */
  authOidcConfigured: boolean
  authOidcName: string
  authGoogleConfigured: boolean
  authGithubConfigured: boolean
  authEmailConfigured: boolean
  registerEnabled: boolean
  /** SSH 凭据保存开关（飞牛版关：不保存密码/私钥，每次手工输入） */
  sshCredentialsEnabled: boolean
  showClockWeather: boolean
  weatherCity: string
  /** 浏览器语言变化计数（languagechange 时递增，驱动跟随系统重译；不持久化） */
  localeTick: number
  featuresSynced: boolean
  prefsSynced: boolean
  /** 任意字段变更统一入口：应用主题/壁纸 + 本地持久化 + 登录后防抖同步 prefs */
  update: (patch: Partial<Persisted>) => void
  setWallpaper: (kind: WallpaperKind, url?: string | null) => void
  syncPrefs: (isLoggedIn: boolean) => Promise<void>
  syncFeatures: (isLoggedIn: boolean) => Promise<void>
  toggleFeature: (key: FeatureKey, isLoggedIn: boolean) => Promise<void>
  applyPreset: (name: PresetName, isLoggedIn: boolean) => Promise<void>
  toggleGroupCollapsed: (groupId: number) => void
  loadSiteMeta: () => Promise<void>
}

let loggedIn = false
let applyingRemote = false
let patchTimer: number | undefined
let syncSeq = 0

let customFavicon = ''
function applyFavicon(dark: boolean) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link) }
  // 管理员设了 favicon 用管理员的；空=默认 favicon 随主题双色版（圆角底+图形，避免纯黑/白在浏览器标签消失）
  link.href = customFavicon || (dark ? '/favicon-dark.svg?v=dual1' : '/favicon-light.svg?v=dual1')
}
function applyTheme(theme: ThemeMode) {
  const dark = theme === 'dark' ||
    (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.classList.toggle('dark', dark)
  localStorage.setItem('geeknav-theme', theme) // index.html 首帧脚本读这个 key
  localStorage.removeItem('home-nav-theme')
  applyFavicon(dark)
}
function applyGlass(on: boolean) {
  document.documentElement.dataset.glass = on ? 'on' : 'off'
}
function applyWallpaper(wallpaper: WallpaperKind, wallpaperUrl: string | null) {
  // 复古像素：值 retro-<color> 拆成 data-wallpaper=retro + data-retro-color
  if (wallpaper.startsWith('solid-')) {
    document.documentElement.dataset.wallpaper = 'solid'
    delete document.documentElement.dataset.retroColor
    const hex = wallpaper.slice(6)
    if (/^[0-9a-f]{6}$/i.test(hex))
      document.documentElement.style.setProperty('--solid-color', `#${hex}`)
  } else if (wallpaper.startsWith('retro-')) {
    document.documentElement.dataset.wallpaper = 'retro'
    document.documentElement.dataset.retroColor = wallpaper.slice(6)
  } else {
    // custom-local 复用 custom 的 CSS（--wallpaper-image 承载 dataURL）
    document.documentElement.dataset.wallpaper = wallpaper === 'custom-local' ? 'custom' : wallpaper
    delete document.documentElement.dataset.retroColor
    document.documentElement.style.removeProperty('--solid-color')
  }
  if ((wallpaper === 'custom' || wallpaper === 'custom-local') && wallpaperUrl)
    document.documentElement.style.setProperty('--wallpaper-image', `url("${wallpaperUrl}")`)
  else document.documentElement.style.removeProperty('--wallpaper-image')
}

/** 模式预设：一键套用开关组合，套用后可单独微调（微调后不再高亮任何预设） */
export type PresetName = 'pure' | 'content' | 'full' | 'default'
export interface PresetCombo {
  features: Record<FeatureKey, boolean>
  autoHideHeader: boolean; showSearch: boolean; showAiAccess: boolean
  homeSections: Record<HomeSectionKey, boolean>
  homeHero: Record<HomeHeroKey, boolean>
}
const ALL_SECTIONS = { pins: true, recent: true, frequent: true }
const ALL_HERO = { greeting: true, subtitle: true, hitokoto: true }
export const PRESETS: Record<PresetName, PresetCombo> = {
  // 纯享导航：只用导航，功能菜单全关、菜单自动隐藏、AI 入口隐藏
  pure: {
    features: { docker: false, monitor: false, prompts: false, skills: false, notes: false, todos: false, terminal: false },
    autoHideHeader: true, showSearch: true, showAiAccess: false,
    homeSections: { ...ALL_SECTIONS },
    homeHero: { greeting: true, subtitle: false, hitokoto: false },
  },
  // 导航+内容：待办/知识库/提示词/Skill 开，Docker/监控关
  content: {
    features: { docker: false, monitor: false, prompts: true, skills: true, notes: true, todos: true, terminal: false },
    autoHideHeader: false, showSearch: true, showAiAccess: true,
    homeSections: { ...ALL_SECTIONS }, homeHero: { ...ALL_HERO },
  },
  // 全功能：全部开（含终端）
  full: {
    features: { docker: true, monitor: true, prompts: true, skills: true, notes: true, todos: true, terminal: true },
    autoHideHeader: false, showSearch: true, showAiAccess: true,
    homeSections: { ...ALL_SECTIONS }, homeHero: { ...ALL_HERO },
  },
  // 恢复默认：出厂组合（终端默认关）
  default: {
    features: { ...defaults.features },
    autoHideHeader: false, showSearch: true, showAiAccess: true,
    homeSections: { ...ALL_SECTIONS }, homeHero: { ...ALL_HERO },
  },
}
/** 当前状态与某预设完全一致才返回它，否则 null（自定义） */
export function matchPreset(s: PresetCombo): PresetName | null {
  for (const name of ['pure', 'content', 'full'] as PresetName[]) {
    const p = PRESETS[name]
    if (s.autoHideHeader === p.autoHideHeader && s.showSearch === p.showSearch
      && s.showAiAccess === p.showAiAccess
      && (Object.keys(p.features) as FeatureKey[]).every((k) => s.features[k] === p.features[k])
      && (Object.keys(p.homeSections) as HomeSectionKey[]).every((k) => s.homeSections[k] === p.homeSections[k])
      && (Object.keys(p.homeHero) as HomeHeroKey[]).every((k) => s.homeHero[k] === p.homeHero[k]))
      return name
  }
  return null
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  const init = load()
  const preset = loadSiteMetaPreset()
  customFavicon = preset.faviconUrl || ''
  document.documentElement.lang = htmlLang(init.locale)
  applyTheme(init.theme)
  applyGlass(init.liquidGlass !== false)
  applyWallpaper(init.wallpaper, init.wallpaperUrl)
  if (init.wallpaper === 'custom-local') {
    // 访客本地壁纸在 IndexedDB，异步取回后套用；取不到（已清缓存）退回极光
    void loadLocalWallpaper().then((url) => {
      if (get().wallpaper !== 'custom-local') return
      if (url) get().update({ wallpaperUrl: url })
      else get().update({ wallpaper: 'aurora', wallpaperUrl: null })
    }).catch(() => undefined)
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (get().theme === 'system') applyTheme('system')
  })
  // 跟随系统时浏览器语言中途变化（改系统/浏览器语言）即时生效，不用刷新
  window.addEventListener('languagechange', () => {
    if (get().locale !== 'system') return
    document.documentElement.lang = htmlLang('system')
    set({ localeTick: get().localeTick + 1 })
  })

  function schedulePrefsPatch() {
    if (!loggedIn || !get().prefsSynced || applyingRemote) return
    window.clearTimeout(patchTimer)
    patchTimer = window.setTimeout(() => {
      const s = get()
      void personalApi.updatePrefs({
        theme: s.theme,
        layout: s.layout === 'comfortable' ? 'cozy' : s.layout,
        linkMode: s.linkMode, searchEngine: s.engine,
        // custom-local 是访客本地壁纸，永不入库同步
        ...(s.wallpaper === 'custom-local' ? {} : { wallpaper: s.wallpaper, wallpaperUrl: s.wallpaperUrl }),
        dockerView: s.dockerView, monitorView: s.monitorView,
        collapsedGroupIds: s.collapsedGroupIds,
        showSearch: s.showSearch, autoHideHeader: s.autoHideHeader, showAiAccess: s.showAiAccess, liquidGlass: s.liquidGlass,
        tourSeen: isTourSeenLocal(),
      }).catch(() => undefined) // 同步失败保留本地，不打扰
    }, 600)
  }

  return {
    ...init,
    siteTitle: preset.title || '', siteIcon: preset.iconUrl || '', siteFavicon: preset.faviconUrl || '',
    footerName: preset.footerName || '', footerIntro: preset.footerIntro || '',
    footerLinks: preset.footerLinks || '', footerCopyright: preset.footerCopyright || '',
    hitokotoEnabled: preset.hitokotoEnabled !== '0' && preset.hitokotoEnabled !== 'false',
    hitokotoApi: preset.hitokotoApi || '', icpBeian: preset.icpBeian || '',
    policeBeian: preset.policeBeian || '', heroSubtitle: preset.heroSubtitle || '',
    contactEmail: preset.contactEmail || '', contactUrl: preset.contactUrl || '',
    authOidcConfigured: preset.authOidcConfigured === '1',
    authOidcName: preset.authOidcName || '统一账号',
    authGoogleConfigured: preset.authGoogleConfigured === '1',
    authGithubConfigured: preset.authGithubConfigured === '1',
    authEmailConfigured: preset.authEmailConfigured === '1',
    registerEnabled: preset.registerEnabled !== '0',
    sshCredentialsEnabled: preset.sshCredentialsEnabled !== '0',
    showClockWeather: true,
    weatherCity: '北京',
    localeTick: 0,
    featuresSynced: false,
    prefsSynced: false,
    update: (patch) => {
      // homeView 与 layout 镜像同步：改四档同步旧字段供同步接口用；
      // 旧入口/远端只改 layout 时反推四档（文件夹档不被远端密度冲掉）
      const cur = get()
      if (patch.homeView) patch = { ...patch, layout: layoutOf(patch.homeView, cur.layout) }
      else if (patch.layout && cur.homeView !== 'folder')
        patch = { ...patch, homeView: homeViewOf(patch.layout) }
      set(patch)
      const s = get()
      document.documentElement.lang = htmlLang(s.locale)
      applyTheme(s.theme)
      applyGlass(s.liquidGlass)
      applyWallpaper(s.wallpaper, s.wallpaperUrl)
      localStorage.setItem(KEY, JSON.stringify({
        theme: s.theme, layout: s.layout, homeView: s.homeView, linkMode: s.linkMode,
        features: s.features, engine: s.engine,
        // custom-local 的 dataURL 在 IndexedDB，设置 JSON 只记种类
        wallpaper: s.wallpaper, wallpaperUrl: s.wallpaper === 'custom-local' ? null : s.wallpaperUrl,
        dockerView: s.dockerView, monitorView: s.monitorView, locale: s.locale,
        collapsedGroupIds: s.collapsedGroupIds, homeSections: s.homeSections, homeHero: s.homeHero,
        showSearch: s.showSearch, autoHideHeader: s.autoHideHeader, showAiAccess: s.showAiAccess, liquidGlass: s.liquidGlass,
      } satisfies Persisted))
      schedulePrefsPatch()
    },
    setWallpaper: (kind, url = get().wallpaperUrl) => get().update({ wallpaper: kind, wallpaperUrl: url }),
    toggleGroupCollapsed: (groupId) => {
      const cur = get().collapsedGroupIds
      get().update({ collapsedGroupIds: cur.includes(groupId)
        ? cur.filter((id) => id !== groupId) : [...cur, groupId] })
    },
    syncPrefs: async (isLoggedIn) => {
      loggedIn = isLoggedIn
      if (!isLoggedIn) { set({ prefsSynced: false }); return }
      try {
        const remote = await personalApi.fetchPrefs()
        // 引导标记以账号为准：账号已看不弹（写本地）；本地已看账号未看则回写账号
        const localTourSeen = isTourSeenLocal()
        useTourStore.getState().resolveAccountSeen(!!remote.tourSeen)
        if (localTourSeen && !remote.tourSeen)
          void personalApi.updatePrefs({ tourSeen: true }).catch(() => undefined)
        applyingRemote = true
        get().update({
          theme: remote.theme,
          layout: remote.layout === 'cozy' ? 'comfortable' : remote.layout,
          linkMode: remote.linkMode,
          engine: remote.searchEngine || 'google',
          wallpaper: remote.wallpaper,
          wallpaperUrl: remote.wallpaperUrl,
          ...(remote.dockerView ? { dockerView: remote.dockerView } : {}),
          ...(remote.monitorView ? { monitorView: remote.monitorView } : {}),
          collapsedGroupIds: remote.collapsedGroupIds?.length
            ? remote.collapsedGroupIds : get().collapsedGroupIds,
          ...(typeof remote.showSearch === 'boolean' ? { showSearch: remote.showSearch } : {}),
          ...(typeof remote.autoHideHeader === 'boolean' ? { autoHideHeader: remote.autoHideHeader } : {}),
          ...(typeof remote.showAiAccess === 'boolean' ? { showAiAccess: remote.showAiAccess } : {}),
          ...(typeof remote.liquidGlass === 'boolean' ? { liquidGlass: remote.liquidGlass } : {}),
        })
        set({
          showClockWeather: remote.showClockWeather !== false,
          weatherCity: remote.weatherCity || '北京',
        })
        applyingRemote = false
        set({ prefsSynced: true })
      } catch {
        applyingRemote = false // 同步失败保留本地值
        useTourStore.getState().resolveAccountSeen(false) // 账号标记拿不到，按本地决定弹不弹
      }
    },
    syncFeatures: async (isLoggedIn) => {
      const seq = ++syncSeq
      if (!isLoggedIn) { set({ featuresSynced: false }); return }
      try {
        const remote = await authApi.fetchFeatures()
        if (seq !== syncSeq) return
        get().update({ features: { ...defaults.features, ...remote } })
        set({ featuresSynced: true })
      } catch { /* 同步失败保留本地值，不阻塞渲染 */ }
    },
    toggleFeature: async (key, isLoggedIn) => {
      const next = !get().features[key]
      get().update({ features: { ...get().features, [key]: next } })
      if (!isLoggedIn) return
      try {
        const remote = await authApi.updateFeatures({ [key]: next })
        get().update({ features: { ...defaults.features, ...remote } })
        set({ featuresSynced: true })
      } catch (e) {
        get().update({ features: { ...get().features, [key]: !next } })
        throw e
      }
    },
    applyPreset: async (name, isLoggedIn) => {
      const p = PRESETS[name]
      const prev = get()
      get().update({
        features: { ...p.features }, autoHideHeader: p.autoHideHeader,
        showSearch: p.showSearch, showAiAccess: p.showAiAccess,
        homeSections: { ...p.homeSections }, homeHero: { ...p.homeHero },
      })
      if (!isLoggedIn) return
      try {
        const remote = await authApi.updateFeatures({ ...p.features })
        get().update({ features: { ...defaults.features, ...remote } })
        set({ featuresSynced: true })
      } catch (e) {
        get().update({
          features: prev.features, autoHideHeader: prev.autoHideHeader,
          showSearch: prev.showSearch, showAiAccess: prev.showAiAccess,
          homeSections: prev.homeSections, homeHero: prev.homeHero,
        })
        throw e
      }
    },
    loadSiteMeta: async () => {
      let meta: Record<string, string>
      try { meta = await personalApi.fetchSiteMeta() } catch { return } // 失败保留首帧预置/缓存
      cacheSiteMeta(meta)
      set({
        siteTitle: meta.title || '', siteIcon: meta.iconUrl || '',
        siteFavicon: meta.faviconUrl || '', footerName: meta.footerName || '',
        footerIntro: meta.footerIntro || '', footerLinks: meta.footerLinks || '',
        footerCopyright: meta.footerCopyright || '',
        hitokotoEnabled: meta.hitokotoEnabled !== '0' && meta.hitokotoEnabled !== 'false',
        hitokotoApi: meta.hitokotoApi || '',
        icpBeian: meta.icpBeian || '', policeBeian: meta.policeBeian || '',
        heroSubtitle: meta.heroSubtitle || '',
        contactEmail: meta.contactEmail || '', contactUrl: meta.contactUrl || '',
      })
      // document.title 由 App 按路由+siteTitle 统一设置
      customFavicon = meta.faviconUrl || ''
      applyTheme(get().theme) // favicon：管理员的优先，空=默认 logo 随主题
    },
  }
})
