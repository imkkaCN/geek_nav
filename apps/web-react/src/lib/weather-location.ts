/**
 * 天气定位（稳定优先，防城市乱飘）：
 * 1) 浏览器定位（用户授权后最准）；2) 本地缓存的最近定位（24h，IP 兜底结果也缓存）；
 * 3) 都没有才由调用方走后端 IP 兜底，IP 结果回填缓存，24h 内不再随出口 IP 变化。
 * 旧逻辑：写死默认「北京」+ 登录 prefs 同步竞态（先挂载取北京、同步后取保存城市），
 * 且从未接浏览器/IP 定位，所以城市来回跳。
 */
export interface WeatherLocation {
  lat: number
  lon: number
  place: string
  source: 'geo' | 'ip' | 'cache'
}

const KEY = 'geeknav-weather-loc'
const TTL_MS = 24 * 60 * 60 * 1000

interface Cached extends WeatherLocation { at: number }

function readCache(): Cached | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Cached | null
    if (!raw || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lon)) return null
    if (Date.now() - raw.at > TTL_MS) return null
    return raw
  } catch { return null }
}

export function cacheWeatherLocation(loc: WeatherLocation): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loc, at: Date.now() } satisfies Cached))
  } catch { /* 隐私模式等写不进去就算了 */ }
}

// 地名反查放后端 /api/weather 做：浏览器直连反查接口在部分网络下失败/超时，
// 地名为空时只会显示「当前位置」；后端返回城市后由 HomePage 回填本地缓存。

function browserPosition(): Promise<GeolocationPosition | null> {
  if (!('geolocation' in navigator) || !window.isSecureContext) return Promise.resolve(null)
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos),
      () => resolve(null), // 拒绝/超时/不可用都不报错，落缓存/IP
      { timeout: 6000, maximumAge: 10 * 60 * 1000, enableHighAccuracy: false })
  })
}

/** 浏览器定位优先；失败用 24h 缓存；都没有返回 null（调用方走 IP 兜底）。 */
export async function resolveWeatherLocation(): Promise<WeatherLocation | null> {
  const cached = readCache()
  // 已明确拒绝过定位就别每次都试，直接用缓存（没缓存则 IP）
  let denied = false
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' })
    denied = perm?.state === 'denied'
  } catch { /* permissions API 不可用时照常尝试定位 */ }

  if (!denied) {
    const pos = await browserPosition()
    if (pos) {
      const lat = pos.coords.latitude
      const lon = pos.coords.longitude
      // 位置没怎么变就复用缓存地名（旧的「当前位置」不算地名）；没有则留空等后端反查回填
      const near = cached && Math.abs(cached.lat - lat) < 0.2 && Math.abs(cached.lon - lon) < 0.2
      const place = near && cached.place && cached.place !== '当前位置' ? cached.place : ''
      const loc: WeatherLocation = { lat, lon, place, source: 'geo' }
      cacheWeatherLocation(loc)
      return loc
    }
  }
  if (cached) return { lat: cached.lat, lon: cached.lon, place: cached.place === '当前位置' ? '' : cached.place, source: 'cache' }
  return null
}
