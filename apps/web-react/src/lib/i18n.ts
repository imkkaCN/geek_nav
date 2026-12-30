// 多语言：9 语言（简中/英/日/韩/西/法/德/葡/俄，无繁体），默认跟随系统，设置里可切换，本地持久化
// 核心文案走 dict；其余全站文案由 DOM 翻译层按 i18n-dict.json（中文原文 -> 8 语）替换
import { systemLocale, useSettingsStore, type Locale, type LocaleMode } from '@/stores/settings'

export type { Locale }
// flag 为 public/flags/<code>.svg 本地图标：Windows 不渲染国旗 emoji，不能用 emoji
export const LOCALES: Array<{ v: Locale; flag: string; label: string; intl: string }> = [
  { v: 'zh', flag: 'cn', label: '简体中文', intl: 'zh-CN' },
  { v: 'en', flag: 'us', label: 'English', intl: 'en-US' },
  { v: 'ja', flag: 'jp', label: '日本語', intl: 'ja-JP' },
  { v: 'ko', flag: 'kr', label: '한국어', intl: 'ko-KR' },
  { v: 'es', flag: 'es', label: 'Español', intl: 'es-ES' },
  { v: 'fr', flag: 'fr', label: 'Français', intl: 'fr-FR' },
  { v: 'de', flag: 'de', label: 'Deutsch', intl: 'de-DE' },
  { v: 'pt', flag: 'pt', label: 'Português', intl: 'pt-PT' },
  { v: 'ru', flag: 'ru', label: 'Русский', intl: 'ru-RU' },
]
export function resolveLocale(mode: LocaleMode): Locale {
  // 跟随系统统一走 settings.systemLocale（浏览器偏好列表匹配，无匹配英文）
  return mode === 'system' ? systemLocale() : mode
}

const dict = {
  zh: {
    nav: '导航', monitor: '监控', prompts: '提示词', notes: '知识库', todos: '待办',
    home: 'GeekNav', settings: '设置', closeSettings: '关闭设置', openMenu: '打开菜单',
    closeMenu: '关闭菜单', account: '账号菜单', profile: '个人中心', myServers: '我的服务器',
    admin: '管理员面板', logout: '退出登录', login: '登录', loginRegister: '登录 / 注册',
    appearance: '外观与布局', theme: '主题', dark: '深色', light: '浅色', system: '跟随系统',
    language: '语言', chinese: '中文', english: 'English',
    wallpaper: '壁纸', loginSync: '（登录后同步）', custom: '自定义', layout: '布局',
    comfortable: '舒适', compact: '紧凑', list: '列表',
    linkDetect: '链接与检测', lanFirst: '内网优先', wanFirst: '外网优先',
    featureMenu: '功能菜单', homeSections: '首页区块', heroGreeting: '问候语', heroSubtitle: '副标题', heroHitokoto: '一言', autoHideHeader: '自动隐藏菜单栏', liquidGlass: '液态玻璃', installApp: '安装应用', installAppHint: '添加到主屏幕，全屏打开', iosInstallStep1: '点浏览器底部的分享按钮', iosInstallStep2: '选择「添加到主屏幕」', iosInstallStep3: '点「添加」，桌面出现 GeekNav 图标', noMoreHint: '不再提示', featureOn: '功能已打开', featureOff: '功能已关闭', preset: '模式预设', presetPure: '纯享导航', presetPureDesc: '只用导航，菜单自动隐藏', presetContent: '导航+内容', presetContentDesc: '待办/知识库/提示词/Skill', presetFull: '全功能', presetFullDesc: 'Docker/监控全部打开', presetDefault: '恢复默认', presetApplied: '已切换到',
    searchPlaceholder: '搜索收藏或网页…', search: '搜索', clear: '清空',
    chooseEngine: '选择搜索引擎',
    greetingLate: '夜深了', greetingMorning: '早上好', greetingForenoon: '上午好',
    greetingNoon: '中午好', greetingAfternoon: '下午好', greetingEvening: '晚上好',
    heroSub: '所有服务，一个入口。', pinned: '置顶', recent: '最近使用', frequent: '最常使用',
    addGroup: '添加分组', addLink: '添加链接',
    footerIntro: '自托管导航：服务、Docker 与监控，一个入口。',
    moreTools: '更多工具', collapse: '收起', otherSites: '其他站点',
    siteHome: '主页', blog: '博客', ipCheck: 'IP 检测', simCards: 'SIM 指南',
    legal: '合规页面', privacy: '隐私政策', terms: '用户协议', disclaimer: '免责声明',
    contact: '联系我们', contactUrl: '联系链接',
    iconExtract: '图标提取', iconLib: '图标库', selfHosted: 'GeekNav · 自托管导航',
    // 服务监控
    svcName: '名称', svcTarget: 'URL / 域名 / IP', svcPort: '端口', svcEvery: '每', svcSec: '秒',
    svcAdd: '添加', svcAdding: '添加中…', svcEdit: '编辑', svcSave: '保存', svcSaving: '保存中…',
    svcCancel: '取消', svcCheckNow: '立即检查', svcChecking: '检查中…', svcDelete: '删除',
    svcAdded: '服务监控已添加', svcUpdated: '服务监控已更新', svcDeleted: '已删除',
    svcCheckDone: '检查完成', svcLoading: '加载中…', svcRetry: '重试',
    svcEmpty: '还没有服务监控，添加 HTTP/TCP/Ping/SSL 检查。',
    svcNeedName: '请填写名称', svcNeedTarget: '请填写 URL / 域名 / IP',
    svcNeedInterval: '检查间隔至少 10 秒',
    ok: '正常', slow: '较慢', down: '不可用', unchecked: '未检查',
    sslCert: 'SSL 证书', checkType: '检查类型', intervalSec: '检查间隔秒',
  },
  en: {
    nav: 'Nav', monitor: 'Monitor', prompts: 'Prompts', notes: 'Knowledge', todos: 'Todos',
    home: 'GeekNav', settings: 'Settings', closeSettings: 'Close settings', openMenu: 'Open menu',
    closeMenu: 'Close menu', account: 'Account menu', profile: 'Profile', myServers: 'My servers',
    admin: 'Admin panel', logout: 'Log out', login: 'Log in', loginRegister: 'Log in / Sign up',
    appearance: 'Appearance & layout', theme: 'Theme', dark: 'Dark', light: 'Light', system: 'System',
    language: 'Language', chinese: '中文', english: 'English',
    wallpaper: 'Wallpaper', loginSync: ' (sync after login)', custom: 'Custom', layout: 'Layout',
    comfortable: 'Comfortable', compact: 'Compact', list: 'List',
    linkDetect: 'Links & checks', lanFirst: 'LAN first', wanFirst: 'WAN first',
    featureMenu: 'Feature menu', homeSections: 'Home sections', heroGreeting: 'Greeting', heroSubtitle: 'Subtitle', heroHitokoto: 'Quote', autoHideHeader: 'Auto-hide menu bar', liquidGlass: 'Liquid Glass', installApp: 'Install app', installAppHint: 'Add to home screen, opens full-screen', iosInstallStep1: 'Tap the Share button in the browser toolbar', iosInstallStep2: 'Choose “Add to Home Screen”', iosInstallStep3: 'Tap “Add” — GeekNav appears on your home screen', noMoreHint: 'Don’t show again', featureOn: ' enabled', featureOff: ' disabled', preset: 'Mode preset', presetPure: 'Nav only', presetPureDesc: 'Navigation only, auto-hide menu', presetContent: 'Nav + content', presetContentDesc: 'Todos / Knowledge / Prompts / Skills', presetFull: 'Full', presetFullDesc: 'Everything incl. Docker & Monitor', presetDefault: 'Reset', presetApplied: 'Switched to ',
    searchPlaceholder: 'Search bookmarks or the web…', search: 'Search', clear: 'Clear',
    chooseEngine: 'Choose search engine',
    greetingLate: 'Up late', greetingMorning: 'Good morning', greetingForenoon: 'Good morning',
    greetingNoon: 'Good noon', greetingAfternoon: 'Good afternoon', greetingEvening: 'Good evening',
    heroSub: 'All your services, one entrance.', pinned: 'Pinned', recent: 'Recent', frequent: 'Frequent',
    addGroup: 'Add group', addLink: 'Add link',
    footerIntro: 'Self-hosted navigation: services, Docker and monitoring in one place.',
    moreTools: 'More tools', collapse: 'Collapse', otherSites: 'Other sites',
    siteHome: 'Home', blog: 'Blog', ipCheck: 'IP Check', simCards: 'SIM Keepalive',
    legal: 'Legal pages', privacy: 'Privacy Policy', terms: 'Terms of Service', disclaimer: 'Disclaimer',
    contact: 'Contact us', contactUrl: 'Contact link',
    iconExtract: 'Icon Extract', iconLib: 'Icon Library', selfHosted: 'GeekNav · self-hosted nav',
    svcName: 'Name', svcTarget: 'URL / domain / IP', svcPort: 'Port', svcEvery: 'every', svcSec: 's',
    svcAdd: 'Add', svcAdding: 'Adding…', svcEdit: 'Edit', svcSave: 'Save', svcSaving: 'Saving…',
    svcCancel: 'Cancel', svcCheckNow: 'Check now', svcChecking: 'Checking…', svcDelete: 'Delete',
    svcAdded: 'Service monitor added', svcUpdated: 'Service monitor updated', svcDeleted: 'Deleted',
    svcCheckDone: 'Check complete', svcLoading: 'Loading…', svcRetry: 'Retry',
    svcEmpty: 'No service monitors yet. Add an HTTP/TCP/Ping/SSL check.',
    svcNeedName: 'Please enter a name', svcNeedTarget: 'Please enter a URL / domain / IP',
    svcNeedInterval: 'Interval must be at least 10 seconds',
    ok: 'OK', slow: 'Slow', down: 'Down', unchecked: 'Unchecked',
    sslCert: 'SSL cert', checkType: 'Check type', intervalSec: 'Interval (seconds)',
  },
} as const
export type MsgKey = keyof typeof dict.zh
export function useLocale(): Locale {
  const mode = useSettingsStore((s) => s.locale)
  useSettingsStore((s) => s.localeTick) // 浏览器语言变化时重渲染（跟随系统）
  return resolveLocale(mode)
}
export function useT() {
  const locale = useLocale()
  // en 用英文 dict；其余语言先渲染中文原文，再由 DOM 翻译层替换
  return (key: MsgKey) => dict[locale === 'en' ? 'en' : 'zh'][key] as string
}

/* ---------------- DOM 翻译层 ----------------
   全站硬编码中文文案（页面/弹窗/toast/placeholder/aria-label/title）按字典替换；
   原文存 WeakMap，切换语言从原文重译；MutationObserver 跟随 React 更新。
   跳过 script/style/code/pre/textarea 与 [data-no-i18n]（语言选项、用户自有标题）。 */
type Dict = Record<string, string> // 单语言：中文原文 -> 当前语言译文
let dictData: Dict | null = null
let enData: Dict | null = null
const dictCache = new Map<Locale, Promise<Dict>>()
let current: Locale = 'zh'
let observer: MutationObserver | null = null
let regex: RegExp | null = null
const origText = new WeakMap<Text, { orig: string; applied: string }>()
const origAttr = new WeakMap<Element, Record<string, { orig: string; applied: string }>>
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt']
const ZH = /[\u4e00-\u9fff]/

const DICT_LOADERS: Record<string, () => Promise<{ default: Dict }>> = {
  en: () => import('./i18n-dict.en.json'), ja: () => import('./i18n-dict.ja.json'),
  ko: () => import('./i18n-dict.ko.json'), es: () => import('./i18n-dict.es.json'),
  fr: () => import('./i18n-dict.fr.json'), de: () => import('./i18n-dict.de.json'),
  pt: () => import('./i18n-dict.pt.json'), ru: () => import('./i18n-dict.ru.json'),
}
function loadDict(locale: Locale): Promise<Dict> {
  let p = dictCache.get(locale)
  if (!p) { p = DICT_LOADERS[locale]().then((m) => m.default); dictCache.set(locale, p) }
  return p
}
function buildRegex() {
  if (!dictData) return
  const keys = Object.keys(dictData).filter((k) => k.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  regex = new RegExp(keys.join('|'), 'g')
}
function translate(s: string): string {
  if (current === 'zh' || !dictData) return s
  // 纯英文原文（如菜单/标题 Skill）也要走整串精确匹配 -> Skills；其余无中文不做子串替换
  const exact = dictData[s.trim()] ?? enData?.[s.trim()]
  if (exact) return s.replace(s.trim(), exact)
  if (!ZH.test(s)) return s
  if (!regex) buildRegex()
  return s.replace(regex!, (m) => dictData![m] ?? enData?.[m] ?? m)
}
function skipNode(n: Node): boolean {
  const el = n instanceof Element ? n : n.parentElement
  return !el || !!el.closest('script,style,code,pre,textarea,[data-no-i18n]')
}
function applyText(n: Text) {
  if (skipNode(n)) return
  const raw = n.nodeValue ?? ''
  if (!ZH.test(raw) && !origText.has(n) && !(dictData?.[raw.trim()] ?? enData?.[raw.trim()])) return
  const prev = origText.get(n)
  // raw 等于上次译文说明 React 没改，用存的原文重译；否则是 React 写入的新原文
  const original = prev && raw === prev.applied ? prev.orig : raw
  const next = translate(original)
  origText.set(n, { orig: original, applied: next })
  if (next !== raw) n.nodeValue = next
}
function applyAttrs(el: Element) {
  if (skipNode(el)) return
  for (const a of ATTRS) {
    const raw = el.getAttribute(a)
    if (raw === null) continue
    const rec = origAttr.get(el) ?? {}
    if (!ZH.test(raw) && rec[a] === undefined && !(dictData?.[raw.trim()] ?? enData?.[raw.trim()])) continue
    const original = rec[a] && raw === rec[a].applied ? rec[a].orig : raw
    const next = translate(original)
    rec[a] = { orig: original, applied: next }; origAttr.set(el, rec)
    if (next !== raw) el.setAttribute(a, next)
  }
}
function walk(root: Node) {
  if (root instanceof Text) { applyText(root); return }
  if (!(root instanceof Element) || skipNode(root)) return
  applyAttrs(root)
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let n: Node | null
  while ((n = tw.nextNode())) {
    if (n instanceof Text) applyText(n)
    else applyAttrs(n as Element)
  }
}
async function applyLocale(locale: Locale) {
  current = locale
  if (locale !== 'zh') { dictData = await loadDict(locale); enData = locale === 'en' ? dictData : await loadDict('en'); if (current !== locale) return; buildRegex() }
  observer?.disconnect()
  walk(document.body)
  if (document.title) document.title = translate(document.title)
  observer ??= new MutationObserver((muts) => {
    observer!.disconnect()
    for (const m of muts) {
      if (m.type === 'characterData') applyText(m.target as Text)
      else if (m.type === 'attributes') applyAttrs(m.target as Element)
      else m.addedNodes.forEach(walk)
    }
    observer!.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
}
let inited = false
export function initI18n() {
  if (inited) return
  inited = true
  void applyLocale(resolveLocale(useSettingsStore.getState().locale))
  useSettingsStore.subscribe((s, prev) => {
    if (s.locale !== prev.locale || s.localeTick !== prev.localeTick)
      void applyLocale(resolveLocale(s.locale))
  })
}

/** 按当前界面语言翻译任意文案（复制话术/后端错误用）；字典未加载时原样返回，缺失键回退英文。 */
export function translateText(s: string): string { return translate(s) }
export function currentLocale(): Locale { return current }
