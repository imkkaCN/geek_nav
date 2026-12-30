/** 单测用内存 Repository / Redis / Config 替身（不依赖 MySQL/Redis）。 */
export function fakeRepo(rows: any[] = []) {
  let seq = rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0);
  const match = (r: any, cond: any) => Object.entries(cond).every(([k, v]: any) => {
    if (v && typeof v === 'object' && v._type === 'in') return v._value.includes(r[k]);
    if (v && typeof v === 'object' && v._type === 'isNull') return r[k] == null;
    if (v && typeof v === 'object' && v._type === 'moreThan') return new Date(r[k]).getTime() > new Date(v._value).getTime();
    if (v && typeof v === 'object' && v._type === 'moreThanOrEqual') return new Date(r[k]).getTime() >= new Date(v._value).getTime();
    if (v && typeof v === 'object' && v._type === 'lessThan') return new Date(r[k]).getTime() < new Date(v._value).getTime();
    if (v && typeof v === 'object' && v._type === 'lessThanOrEqual') return new Date(r[k]).getTime() <= new Date(v._value).getTime();
    if (v && typeof v === 'object' && v._type === 'between')
      return new Date(r[k]).getTime() >= new Date(v._value[0]).getTime()
        && new Date(r[k]).getTime() <= new Date(v._value[1]).getTime();
    return r[k] === v;
  });
  function fakeSave(x: any) { if (!x.id) x.id = ++seq; if (!rows.includes(x)) rows.push(x); return x; }
  return {
    rows,
    create: (x: any) => ({ ...x }),
    save: async (x: any) => (Array.isArray(x) ? x.map(fakeSave) : fakeSave(x)),
    findOne: async ({ where }: any) => rows.find((r) => match(r, where)) ?? null,
    find: async (opts: any = {}) => {
      let out = rows;
      if (opts.where) {
        const conds = Array.isArray(opts.where) ? opts.where : [opts.where];
        out = rows.filter((r) => conds.some((c: any) => match(r, c)));
      }
      const sorted = [...out].sort((a, b) => {
        const ord = opts.order ?? {};
        for (const [k, dir] of Object.entries(ord)) {
          const d = (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === 'DESC' ? -1 : 1);
          if (d) return d;
        }
        return (a.sort ?? 0) - (b.sort ?? 0) || (a.id ?? 0) - (b.id ?? 0);
      });
      const skipped = opts.skip ? sorted.slice(opts.skip) : sorted;
      return opts.take ? skipped.slice(0, opts.take) : skipped;
    },
    update: async (where: any, partial: any) => {
      for (const r of rows) if (match(r, where)) Object.assign(r, partial);
    },
    count: async (opts: any = {}) => (opts.where ? rows.filter((r) => match(r, opts.where)).length : rows.length),
    maximum: async (col: string, where: any) => {
      const m = rows.filter((r) => match(r, where));
      return m.length ? Math.max(...m.map((r) => r[col] ?? r.sort ?? 0)) : null;
    },
    delete: async (where: any) => {
      for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], where)) rows.splice(i, 1);
    },
    remove: async (x: any) => { const i = rows.indexOf(x); if (i >= 0) rows.splice(i, 1); },
  };
}

export function fakeRedis() {
  const m = new Map<string, { v: string; exp: number }>();
  const counters = new Map<string, number>();
  return {
    store: m,
    get: async (k: string) => {
      const e = m.get(k);
      if (!e || e.exp < Date.now()) { m.delete(k); return null; }
      return e.v;
    },
    set: async (k: string, v: string, ttlSec: number) => { m.set(k, { v, exp: Date.now() + ttlSec * 1000 }); },
    del: async (k: string) => { m.delete(k); },
    incrWindow: async (k: string) => { const n = (counters.get(k) ?? 0) + 1; counters.set(k, n); return n; },
    incrWindowTtl: async (k: string, windowSec: number) => {
      const n = (counters.get(k) ?? 0) + 1; counters.set(k, n);
      return { count: n, ttlSec: windowSec };
    },
    ttlSec: async (k: string) => {
      const e = m.get(k);
      return e && e.exp > Date.now() ? Math.ceil((e.exp - Date.now()) / 1000) : 0;
    },
    pushList: async (k: string, v: string, cap: number) => {
      const arr = (m as any).lists?.get(k) ?? [];
      arr.unshift(v);
      ((m as any).lists ??= new Map()).set(k, arr.slice(0, cap));
    },
    getList: async (k: string, cap: number) => ((m as any).lists?.get(k) ?? []).slice(0, cap),
    ping: async () => 'ok',
  };
}

export const fakeCfg = (env: Record<string, string> = {}) =>
  ({ get: (k: string, d?: string) => env[k] ?? d }) as any;

export const admin = { id: 1, role: 'admin' } as any;
export const user = { id: 2, role: 'user' } as any;
export const other = { id: 3, role: 'user' } as any;
