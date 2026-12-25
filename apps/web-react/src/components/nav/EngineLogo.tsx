/** 搜索引擎品牌标记（内联 SVG，离线/国内可达，不依赖外部 favicon；路径移植自 Vue 版） */
export default function EngineLogo({ id, size = 26 }: { id: string; size?: number }) {
  if (id === 'google') return (
    <svg className="shrink-0 bg-transparent" style={{ width: size, height: size }} viewBox="0 0 24 24" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.1 3.7-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5L1.3 17.2C3.3 21.2 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4L1.3 6.8C.5 8.4 0 10.1 0 12s.5 3.6 1.3 5.2l3.9-2.8z"/><path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.8 1.3 6.8l3.9 2.8c.9-2.8 3.6-4.9 6.8-4.9z"/></svg>
  )
  if (id === 'bing') return (
    <svg className="shrink-0 bg-transparent" style={{ width: size, height: size }} viewBox="0 0 24 24" aria-hidden><path fill="#00809d" d="M5.6 2.6v13.9l3.9 1.5 4.6-2.3-3.3-1.8 3.5-2.1c.5-.3 1-.8 1-1.5V6.9L9.5 4.5v8.3L7.7 11V3.6L5.6 2.6zm9.9 9.4-3.3 2 6.2 3.4c.9.5 1.6 1.4 1.6 2.5 0 1.5-1.2 2.5-2.8 2.5-1 0-2-.3-3-.9l-5.5-3.2 2.2 2.9 4.9 2c.8.3 1.7.5 2.6.5 2.9 0 5-1.9 5-4.6 0-1.9-1.1-3.4-2.9-4.4l-5-2.7z" transform="scale(.92) translate(1 0)"/></svg>
  )
  if (id === 'baidu') return (
    <svg className="shrink-0 bg-transparent" style={{ width: size, height: size }} viewBox="0 0 24 24" aria-hidden><g fill="#306eff"><ellipse cx="5.2" cy="9.5" rx="2.1" ry="2.8" transform="rotate(-18 5.2 9.5)"/><ellipse cx="9.3" cy="5.6" rx="2.2" ry="3"/><ellipse cx="14.7" cy="5.6" rx="2.2" ry="3"/><ellipse cx="18.8" cy="9.5" rx="2.1" ry="2.8" transform="rotate(18 18.8 9.5)"/><path d="M12 11.2c3.4 0 6.4 2.9 6.4 6 0 2.4-1.9 3.9-4.2 3.9-1 0-1.4-.3-2.2-.3s-1.2.3-2.2.3c-2.3 0-4.2-1.5-4.2-3.9 0-3.1 3-6 6.4-6z"/></g></svg>
  )
  if (true) return (
    <svg className="shrink-0 bg-transparent" style={{ width: size, height: size }} viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="11" fill="#de5833"/><path fill="#fff" d="M7.2 15.6c-.4-1.8.3-3.4 1.7-4.4-.5-.6-.8-1.4-.7-2.3.1-1.6 1.5-2.9 3.1-2.8 1.2.1 2.2.9 2.6 2 .9-.2 1.9 0 2.6.6l1.7-1.2c.3-.2.8 0 .8.4l-.2 2c.5.7.7 1.5.5 2.4-.3 1.6-1.7 2.7-3.3 2.6-.4 0-.8-.1-1.1-.3-.5.8-1.4 1.3-2.4 1.3-1.1 0-2.1-.6-2.6-1.5-.3.4-.8.7-1.3.8-.5.1-1.1-.2-1.4-.6z"/><circle cx="11.4" cy="9.3" r=".9" fill="#333"/></svg>
  )
}
