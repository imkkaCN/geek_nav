import { apiFetch, jsonBody } from './client'

/** 第六阶段个人数据：prefs/pins/recent/clicks/site-meta/wallpaper（登录隔离）。 */
export interface UserPrefs {
  wallpaper: 'none' | 'aurora' | 'grid' | 'sunset' | 'ocean' | 'custom'
    | 'rays' | 'waves' | 'peaks'
    | 'retro-mustard' | 'retro-gray' | 'retro-cream' | 'retro-blue'
    | 'retro-red' | 'retro-purple' | 'retro-green' | 'retro-orange'
    | `solid-${string}`
  wallpaperUrl: string | null
  layout: 'cozy' | 'compact' | 'list'
  dockerView: 'card' | 'list'
  monitorView: 'card' | 'list'
  showClockWeather: boolean
  weatherCity: string
  weatherMode: 'city' | 'geo'
  weatherLat: number | null
  weatherLon: number | null
  weatherPlace: string
  theme: 'dark' | 'light' | 'system'
  linkMode: 'lan' | 'wan'
  searchEngine: string
  collapsedGroupIds: number[]
  showSearch: boolean
  autoHideHeader: boolean
  showAiAccess: boolean
  liquidGlass: boolean
  tourSeen: boolean
}
export async function fetchPrefs(): Promise<UserPrefs> {
  const { prefs } = await apiFetch<{ prefs: UserPrefs }>('/users/me/prefs')
  return prefs
}
export async function updatePrefs(patch: Partial<UserPrefs>): Promise<UserPrefs> {
  const { prefs } = await apiFetch<{ prefs: UserPrefs }>('/users/me/prefs', {
    method: 'PATCH', ...jsonBody({ prefs: patch }),
  })
  return prefs
}

export interface PinRow { itemId: number; sort: number }
export interface RecentRow { itemId: number; atMs: number; sort: number }
export interface ClickRow { itemId: number; clicks: number }
export async function fetchPins(): Promise<PinRow[]> {
  return (await apiFetch<{ pins: PinRow[] }>('/users/me/pins')).pins
}
export async function addPin(itemId: number): Promise<PinRow[]> {
  return (await apiFetch<{ pins: PinRow[] }>('/users/me/pins', { method: 'POST', ...jsonBody({ itemId }) })).pins
}
export async function removePin(itemId: number): Promise<PinRow[]> {
  return (await apiFetch<{ pins: PinRow[] }>(`/users/me/pins/${itemId}`, { method: 'DELETE' })).pins
}
export async function fetchRecent(): Promise<RecentRow[]> {
  return (await apiFetch<{ recent: RecentRow[] }>('/users/me/recent')).recent
}
export async function fetchClicks(): Promise<ClickRow[]> {
  return (await apiFetch<{ clicks: ClickRow[] }>('/users/me/clicks')).clicks
}
/** 点击计数 +1 并同步最近使用（后端一次完成） */
export async function recordClick(itemId: number): Promise<void> {
  await apiFetch('/users/me/clicks', { method: 'POST', ...jsonBody({ itemId }) })
}

export async function updateSiteMeta(key: string, value: string): Promise<void> {
  await apiFetch(`/site-meta/${encodeURIComponent(key)}`, { method: 'PUT', ...jsonBody({ value }) })
}
export async function fetchSiteMeta(): Promise<Record<string, string>> {
  try {
    return (await apiFetch<{ meta: Record<string, string> }>('/site-meta')).meta
  } catch { return {} }
}
export async function uploadSiteIcon(kind: 'icon' | 'favicon', file: File): Promise<{ url: string }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch(`/site-meta/${kind}/upload`, { method: 'POST', body: fd })
}
export async function uploadWallpaper(file: File): Promise<{ wallpaperUrl: string }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch('/users/me/wallpaper', { method: 'POST', body: fd })
}
export async function deleteWallpaper(): Promise<void> {
  await apiFetch('/users/me/wallpaper', { method: 'DELETE' })
}
