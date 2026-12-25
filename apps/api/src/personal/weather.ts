/** 天气（现网 /api/weather 同形）：Open-Meteo 免费无 key，城市名先地理编码。30 分钟内存缓存。
 *  定位优先级由前端决定：浏览器定位 lat/lon(+place) > 本地缓存 > ?ip=1 后端 IP 兜底 > city。
 *  IP 定位结果按 IP 缓存 24h，避免出口 IP 在多地之间跳时城市跟着飘。 */
const cache = new Map<string, { at: number; data: any }>();
const ipCache = new Map<string, { at: number; loc: { lat: number; lon: number; place: string } }>();
const placeCache = new Map<string, { at: number; place: string }>();
const WMO: Record<number, string> = {
  0: '晴', 1: '晴间多云', 2: '多云', 3: '阴', 45: '雾', 48: '雾凇',
  51: '毛毛雨', 53: '毛毛雨', 55: '毛毛雨', 56: '冻雨', 57: '冻雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '阵雨', 81: '阵雨', 82: '暴雨', 85: '阵雪', 86: '阵雪',
  95: '雷阵雨', 96: '雷阵雨伴冰雹', 99: '雷阵雨伴冰雹',
};
async function getJson(url: string, timeoutMs = 8000): Promise<any> {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'GeekNav/1.0 (self-hosted navigation weather)' },
  });
  if (!r.ok) throw new Error(`weather upstream ${r.status}`);
  return r.json();
}

const stripCity = (s: unknown) => String(s ?? '').trim().replace(/市$/, '');

/** BigDataCloud 反查结果取城市（city 优先，如示例市→示例）。 */
export function parseBigDataCloudPlace(j: any): string {
  return stripCity(j?.city || j?.locality || j?.principalSubdivision);
}

/** Nominatim 反查取城市：address.city 常是区县，优先 display_name 里的「…市」。 */
export function parseNominatimPlace(j: any): string {
  const parts = String(j?.display_name ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  const cityPart = parts.find((p) => /市$/.test(p));
  if (cityPart) return stripCity(cityPart);
  const a = j?.address ?? {};
  return stripCity(a.city || a.town || a.village || a.municipality || a.county || a.state);
}

/**
 * 坐标反查城市（服务端做：浏览器直连 BigDataCloud 在用户网络下失败/超时，
 * 地名为空就只剩「当前位置」；服务端实测该接口可达）。
 * BigDataCloud 优先、Nominatim 兜底；成功结果按约 1km 网格缓存 24h。
 */
export async function reversePlace(lat: number, lon: number): Promise<string> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit.place;
  let place = '';
  try {
    place = parseBigDataCloudPlace(await getJson(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=zh`, 4000));
  } catch { /* 落 Nominatim */ }
  if (!place) {
    try {
      place = parseNominatimPlace(await getJson(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=zh-CN`, 4000));
    } catch { /* 两家都失败才显示「当前位置」 */ }
  }
  if (place) placeCache.set(key, { at: Date.now(), place });
  return place;
}

export function isPrivateIp(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/, '');
  return v4 === '::1' || v4.startsWith('127.') || v4.startsWith('10.') ||
    v4.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(v4) ||
    v4.startsWith('169.254.') || v4.startsWith('fc') || v4.startsWith('fd') || v4.startsWith('fe80');
}

/** IP 兜底定位（ip-api 免费版，服务端调用）；私网/保留地址直接抛错，前端落缓存/默认城市。 */
async function locateByIp(ip: string) {
  if (!ip || isPrivateIp(ip)) throw new Error('ip location unavailable (private)');
  const hit = ipCache.get(ip);
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit.loc;
  const j = await getJson(`http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,city,regionName,lat,lon`);
  if (j?.status !== 'success' || !Number.isFinite(j.lat) || !Number.isFinite(j.lon))
    throw new Error('ip location unavailable');
  const loc = { lat: Number(j.lat), lon: Number(j.lon), place: String(j.city || j.regionName || '').replace(/市$/, '') };
  ipCache.set(ip, { at: Date.now(), loc });
  return loc;
}

export async function fetchWeather(
  city?: string, lat?: number, lon?: number, place?: string, clientIp?: string,
) {
  let name = (place || '').trim(), admin = '', la = lat, lo = lon;
  if ((la == null || lo == null) && clientIp) {
    try {
      const loc = await locateByIp(clientIp);
      la = loc.lat; lo = loc.lon; name = name || loc.place;
    } catch { /* IP 定位失败落到 city 兜底，不 500 */ }
  }
  if (la != null && lo != null &&
      (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180))
    throw new Error('lat/lon 不合法');
  // 有坐标没地名（或旧缓存的「当前位置」）时服务端反查城市，不再直接显示「当前位置」
  if (la != null && lo != null && (!name || name === '当前位置'))
    name = await reversePlace(la, lo);
  // 坐标取 2 位小数做缓存键：定位小抖动不重复打上游、显示不跳
  const key = la != null && lo != null
    ? `geo:${la.toFixed(2)},${lo.toFixed(2)}:${name}` : `city:${city || '北京'}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.data;
  if (la == null || lo == null) {
    name = name || city || '北京';
    const g = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=zh&format=json`);
    const first = g?.results?.[0];
    if (!first) throw new Error('城市未找到');
    name = first.name; admin = first.admin1 ?? ''; la = first.latitude; lo = first.longitude;
  }
  if (!name) name = '当前位置'; // 有坐标没地名时绝不冒充默认城市
  const w = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}` +
    `&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`);
  const code = Number(w?.current?.weather_code ?? 3);
  const data = {
    city: name, admin, lat: la, lon: lo,
    temp: w?.current?.temperature_2m ?? null, code, text: WMO[code] ?? '阴',
    wind: w?.current?.wind_speed_10m ?? null,
    max: w?.daily?.temperature_2m_max?.[0] ?? null,
    min: w?.daily?.temperature_2m_min?.[0] ?? null,
    at: new Date().toISOString(),
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}
