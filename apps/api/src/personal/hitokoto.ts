/**
 * 每日一言：管理员在站点设置里配置开关与 API（site-meta: hitokotoEnabled/hitokotoApi）。
 * 默认一言 https://v1.hitokoto.cn/（免 key）；每次刷新换一句不缓存，拉取失败用本地词库随机兜底。
 * API 地址由管理员填写，仍拦截私网/localhost，避免被当内网探测跳板。
 */
export const HITOKOTO_DEFAULT_API =
  'https://v1.hitokoto.cn/?encode=json&max_length=45&c=d&c=i&c=k';

const FALLBACK: Array<{ text: string; from: string }> = [
  { text: '种一棵树最好的时间是十年前，其次是现在。', from: '谚语' },
  { text: '路漫漫其修远兮，吾将上下而求索。', from: '屈原' },
  { text: '不积跬步，无以至千里。', from: '荀子' },
  { text: '山重水复疑无路，柳暗花明又一村。', from: '陆游' },
  { text: '海内存知己，天涯若比邻。', from: '王勃' },
  { text: '纸上得来终觉浅，绝知此事要躬行。', from: '陆游' },
  { text: '问渠那得清如许，为有源头活水来。', from: '朱熹' },
  { text: '长风破浪会有时，直挂云帆济沧海。', from: '李白' },
  { text: '不畏浮云遮望眼，自缘身在最高层。', from: '王安石' },
  { text: '千淘万漉虽辛苦，吹尽狂沙始到金。', from: '刘禹锡' },
  { text: '博观而约取，厚积而薄发。', from: '苏轼' },
  { text: '知之者不如好之者，好之者不如乐之者。', from: '孔子' },
  { text: '业精于勤，荒于嬉；行成于思，毁于随。', from: '韩愈' },
  { text: '落霞与孤鹜齐飞，秋水共长天一色。', from: '王勃' },
];

export interface HitokotoResult {
  enabled: boolean;
  text: string;
  from: string;
  source: 'api' | 'local' | 'off';
  date: string;
}

function todayKey(): string {
  // 以 Asia/Shanghai 日期为准（容器 TZ 亦为该时区，这里显式指定不依赖环境）
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

function fallbackFor(): { text: string; from: string } {
  return FALLBACK[Math.floor(Math.random() * FALLBACK.length)];
}

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

export async function fetchHitokoto(meta: Record<string, string>): Promise<HitokotoResult> {
  const date = todayKey();
  if (meta.hitokotoEnabled === '0' || meta.hitokotoEnabled === 'false')
    return { enabled: false, text: '', from: '', source: 'off', date };
  const api = (meta.hitokotoApi || '').trim() || HITOKOTO_DEFAULT_API;
  let result: HitokotoResult | null = null;
  try {
    const url = new URL(api);
    if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname))
      throw new Error('hitokoto api not allowed');
    url.searchParams.set('_', `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const r = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    });
    if (!r.ok) throw new Error(`hitokoto upstream ${r.status}`);
    const j: any = await r.json();
    const text = String(j?.hitokoto ?? j?.text ?? j?.content ?? '').trim().slice(0, 120);
    if (!text) throw new Error('hitokoto empty');
    const from = [j?.from_who, j?.from ?? j?.author ?? j?.source]
      .map((x) => (x == null ? '' : String(x).trim())).filter(Boolean).join(' · ').slice(0, 60);
    result = { enabled: true, text, from, source: 'api', date };
  } catch {
    const f = fallbackFor();
    result = { enabled: true, text: f.text, from: f.from, source: 'local', date };
  }
  return result;
}
