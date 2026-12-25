// component: cult-ui native（天气动画图标，纯 SVG + CSS keyframes，见 index.css .wx-*）
export type WeatherKind =
  | 'sun' | 'moon' | 'partly' | 'cloudy' | 'overcast'
  | 'fog' | 'rain' | 'snow' | 'thunder'

/** WMO weather_code -> 图标类型；晴/晴间多云夜间换月亮 */
export function weatherKind(code: number | null | undefined, hour: number): WeatherKind {
  const night = hour >= 18 || hour < 6
  switch (code) {
    case 0: return night ? 'moon' : 'sun'
    case 1: return night ? 'moon' : 'partly'
    case 2: return 'partly'
    case 3: return 'overcast'
    case 45: case 48: return 'fog'
    case 71: case 73: case 75: case 77: case 85: case 86: return 'snow'
    case 95: case 96: case 99: return 'thunder'
    case 51: case 53: case 55: case 56: case 57:
    case 61: case 63: case 65: case 66: case 67:
    case 80: case 81: case 82: return 'rain'
    default: return 'cloudy'
  }
}

const SUN = '#f59e0b'
const CLOUD = '#94a3b8'
const RAIN = '#38bdf8'
const SNOW = '#7dd3fc'
const BOLT = '#eab308'

function SunCore({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const rays = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4)
  return (
    <g className="wx-rays" style={{ transformOrigin: `${cx}px ${cy}px` }}>
      {rays.map((a, i) => (
        <line key={i} x1={cx + Math.cos(a) * (r + 1.6)} y1={cy + Math.sin(a) * (r + 1.6)}
          x2={cx + Math.cos(a) * (r + 3.4)} y2={cy + Math.sin(a) * (r + 3.4)}
          stroke={SUN} strokeWidth="1.7" strokeLinecap="round" />
      ))}
    </g>
  )
}

function CloudShape({ x = 0, y = 0, scale = 1, fill = CLOUD, className = 'wx-cloud' }:
  { x?: number; y?: number; scale?: number; fill?: string; className?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g className={className}>
        <path d="M7 18.5a4.2 4.2 0 0 1-.6-8.35A5.6 5.6 0 0 1 17.3 8.6 4.4 4.4 0 0 1 17.5 18.5Z"
          fill={fill} opacity=".92" />
      </g>
    </g>
  )
}

export default function WeatherIcon({ kind, size = 24 }: { kind: WeatherKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"
      className="shrink-0 overflow-visible" data-weather-icon={kind}>
      {kind === 'sun' && (<>
        <SunCore cx={12} cy={12} r={4.6} />
        <circle cx="12" cy="12" r="4.6" fill={SUN} className="wx-pulse"
          style={{ transformOrigin: '12px 12px' }} />
      </>)}
      {kind === 'moon' && (<>
        <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" fill="#facc15"
          className="wx-float" />
        <circle cx="17.5" cy="5.5" r="1.1" fill="#facc15" className="wx-twinkle" />
        <circle cx="20.5" cy="9" r=".8" fill="#facc15" className="wx-twinkle" style={{ animationDelay: '.7s' }} />
      </>)}
      {kind === 'partly' && (<>
        <SunCore cx={8.5} cy={8} r={3.4} />
        <circle cx="8.5" cy="8" r="3.4" fill={SUN} />
        <CloudShape x={2.5} y={4.5} scale={.92} />
      </>)}
      {(kind === 'cloudy' || kind === 'overcast') && (<>
        <CloudShape x={-1.5} y={-2.5} scale={.82} fill={CLOUD} className="wx-cloud wx-cloud-back" />
        <CloudShape x={2} y={2.5} scale={.95} fill={kind === 'overcast' ? '#64748b' : CLOUD} />
      </>)}
      {kind === 'fog' && (<>
        <CloudShape x={1} y={-3} scale={.95} />
        {[17.5, 20, 22.5].map((y, i) => (
          <line key={y} x1="5" y1={y} x2="19" y2={y} stroke={CLOUD} strokeWidth="1.8"
            strokeLinecap="round" className="wx-fog" style={{ animationDelay: `${i * .35}s` }} />
        ))}
      </>)}
      {(kind === 'rain' || kind === 'snow' || kind === 'thunder') && (<>
        <CloudShape x={1} y={-3.5} scale={.95} fill={kind === 'thunder' ? '#64748b' : CLOUD} />
        {kind === 'rain' && [7.5, 12, 16.5].map((x, i) => (
          <line key={x} x1={x} y1="16.5" x2={x - 1.4} y2="20.5" stroke={RAIN} strokeWidth="1.9"
            strokeLinecap="round" className="wx-drop" style={{ animationDelay: `${i * .28}s` }} />
        ))}
        {kind === 'snow' && [7.5, 12, 16.5].map((x, i) => (
          <g key={x} className="wx-flake" style={{ animationDelay: `${i * .45}s` }}>
            <path d={`M${x} 16.8v4M${x - 1.7} 17.8l3.4 2M${x + 1.7} 17.8l-3.4 2`}
              stroke={SNOW} strokeWidth="1.4" strokeLinecap="round" />
          </g>
        ))}
        {kind === 'thunder' && (
          <path d="M12.8 14.5 9.6 19h2.5l-1.2 3.6 4-4.9h-2.6l1.6-3.2Z" fill={BOLT} className="wx-bolt" />
        )}
      </>)}
    </svg>
  )
}
