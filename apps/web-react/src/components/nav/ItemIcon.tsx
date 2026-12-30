'use client'
import { useEffect, useMemo, useState } from 'react'
import { API_BASE } from '@/api/client'

function isPrivateHost(h: string) {
  return /^(localhost|.*\.local)$/i.test(h)
    || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(h)
    || !h.includes('.')
}

/** 图标回退链：存量 icon（公网 https 直连）→ 服务端 site-icon 代理抓 favicon → 彩色首字徽章 */
export default function ItemIcon({ title, icon, url, size = 44, fill = false }: {
  title: string; icon?: string; url?: string; size?: number; fill?: boolean
}) {
  const candidates = useMemo(() => {
    const list: string[] = []
    const proxy = (u: string) => `${API_BASE}/site-icon?u=${encodeURIComponent(u)}`
    const ic = (icon || '').trim()
    if (ic.startsWith('/') || ic.startsWith('data:')) list.push(ic)
    else if (/^(https?:)?\/\//.test(ic)) {
      const abs = ic.startsWith('//') ? location.protocol + ic : ic
      let host = ''
      try { host = new URL(abs).hostname } catch { /* ignore */ }
      list.push(abs.startsWith('https://') && !isPrivateHost(host) ? abs : proxy(abs))
    }
    if (url && /^https?:\/\//.test(url)) list.push(proxy(url))
    return [...new Set(list)]
  }, [icon, url])
  const [idx, setIdx] = useState(0)
  useEffect(() => { setIdx(0) }, [candidates])
  let h = 0
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const hue = h % 360
  const color = `linear-gradient(135deg, hsl(${hue} 72% 52%), hsl(${(hue + 42) % 360} 78% 46%))`
  const initial = title.trim().slice(0, 1).toUpperCase() || '?'
  const cls = fill
    ? 'absolute inset-0 h-full w-full min-h-0 min-w-0 rounded-[5px]'
    : size < 34
      ? 'shrink-0 rounded-md'
      : 'shrink-0 rounded-[13px] max-sm:!size-12 max-sm:rounded-xl'
  const src = candidates[idx]
  if (src) {
    return (
      <img src={src} alt="" draggable={false} loading="lazy"
        onError={() => setIdx(idx + 1)}
        onLoad={(e) => { if (!e.currentTarget.naturalWidth) setIdx(idx + 1) }}
        className={`${cls} bg-transparent object-contain`}
        style={fill ? undefined : { width: size, height: size }} />
    )
  }
  return (
    <span aria-hidden className={`${cls} grid place-items-center font-bold text-white`}
      style={fill
        ? { background: color, fontSize: 11 }
        : { width: size, height: size, background: color, fontSize: size * 0.42 }}>
      {initial}
    </span>
  )
}
