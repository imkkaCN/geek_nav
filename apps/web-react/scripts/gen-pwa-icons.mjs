// PWA 图标生成：纯 Node 零依赖（SDF 光栅化 + zlib 写 PNG），构建时生成到 public/。
// 仓库只存文本脚本，不存二进制图标（推送通道只支持 UTF-8）；生成物已 gitignore。
// 图形与 public/favicon-dark.svg 同源：深底 #14161a + 浅图形 #f5f5f7，
// G 环（圆心 256,256 半径 169 线宽 42，右侧开口）+ 斜线 + 箭头 + 横杠。
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BG = [0x14, 0x16, 0x1a]
const FG = [0xf5, 0xf5, 0xf7]

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** 点到线段距离（512 坐标系） */
function segDist(x, y, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy))
}

/** 点到多边形带符号距离：内负外正 */
function polySdf(x, y, pts) {
  let d = Infinity
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    d = Math.min(d, segDist(x, y, xi, yi, xj, yj))
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside ? -d : d
}

/** 图形 SDF（512 坐标系）：负=图形内 */
function glyphSdf(x, y) {
  // G 环：弧从 -52° 绕左侧到 2°，右侧开口；开口区按端点圆头收口
  const ang = (Math.atan2(y - 256, x - 256) * 180) / Math.PI
  const ring = ang > -52 && ang < 2
    ? Math.min(Math.hypot(x - 360, y - 123), Math.hypot(x - 425, y - 262)) - 21
    : Math.abs(Math.hypot(x - 256, y - 256) - 169) - 21
  const slash = segDist(x, y, 138, 374, 392, 120) - 22
  const arrow = polySdf(x, y, [[320, 84], [432, 84], [432, 196], [386, 130]])
  const bar = polySdf(x, y, [[332, 257], [446, 257], [446, 299], [288, 299]])
  return Math.min(ring, slash, arrow, bar)
}

/** 圆角矩形 SDF */
function roundedRectSdf(x, y, size, r) {
  const qx = Math.abs(x - size / 2) - (size / 2 - r)
  const qy = Math.abs(y - size / 2) - (size / 2 - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

/**
 * 渲染图标 RGBA。
 * scale/offset：图形在 512 画布中的缩放与偏移（与 favicon 的 translate+scale 一致）。
 * rounded：底是否圆角（any 图标圆角透明边；maskable/apple 全幅出血，系统自己裁）。
 */
function render(size, { scale, offset, rounded }) {
  const rgba = Buffer.alloc(size * size * 4)
  const unit = 512 / size // 每像素对应的 512 坐标单位，SDF 换算成像素做抗锯齿
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const cx = ((px + 0.5) / size) * 512
      const cy = ((py + 0.5) / size) * 512
      const bgCov = rounded ? clamp01(0.5 - roundedRectSdf(cx, cy, 512, 112) / unit) : 1
      const fgCov = clamp01(0.5 - glyphSdf((cx - offset) / scale, (cy - offset) / scale) / (unit / scale))
      const i = (py * size + px) * 4
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(BG[c] + (FG[c] - BG[c]) * fgCov)
      rgba[i + 3] = Math.round(255 * bgCov)
    }
  }
  return rgba
}

// ---- PNG 编码（CRC32 + zlib，滤镜全 None，平色图标体积足够小） ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const jobs = [
  // any：与 favicon 同构图（圆角底 + 图形 0.762 缩放）
  ['icon-192.png', 192, { scale: 0.762, offset: 61, rounded: true }],
  ['icon-512.png', 512, { scale: 0.762, offset: 61, rounded: true }],
  // maskable：全幅底，图形缩进安全区（中心 80% 圆内），系统裁圆/方都不切图形
  ['icon-maskable-512.png', 512, { scale: 0.6, offset: 102.4, rounded: false }],
  // iOS 主屏幕：全幅底（iOS 自己圆角），180px
  ['apple-touch-icon.png', 180, { scale: 0.762, offset: 61, rounded: false }],
]
for (const [name, size, opts] of jobs) {
  const png = encodePng(size, render(size, opts))
  writeFileSync(join(publicDir, name), png)
  console.log(`pwa icon ${name} ${size}x${size} ${png.length}B`)
}
