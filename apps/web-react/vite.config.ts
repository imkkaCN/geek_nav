import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

// 与 Vue 版一致：API 基址 VITE_API_BASE（默认 /api），dev/preview 代理到后端。
// React 版端口错开 Vue 版（5173/4173），便于两版并行对照。
const proxy = {
  '/api': {
    target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:3012',
    changeOrigin: true,
  },
}
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: true, port: 5174, proxy },
  preview: { host: true, port: 4174, proxy },
})
