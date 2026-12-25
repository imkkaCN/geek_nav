import type { NavGroup } from './types'

/** VITE_USE_MOCK=1 时的独立预览数据（非真实收藏） */
export const mockGroups: NavGroup[] = [
  {
    id: 'g1', name: '常用服务',
    items: [
      { id: 'm1', title: 'NAS', url: 'https://example.com', lanUrl: 'http://192.168.1.11:5666', description: '家庭 NAS', type: 'link', status: 'online', children: [] },
      { id: 'm2', title: 'Dockge', url: 'https://example.com', description: 'Docker Compose 管理', type: 'link', status: 'online', children: [] },
      { id: 'm3', title: 'Beszel', url: 'https://example.com', description: '服务器监控', type: 'link', status: 'unknown', children: [] },
      {
        id: 'm4', title: '数据库', url: '', description: 'MySQL / Redis 面板', type: 'folder', status: 'online',
        children: Array.from({ length: 6 }, (_, i) => ({
          id: `m4-${i}`, title: ['MySQL Prod', 'Redis Prod', 'MySQL Dev', 'Redis Dev', 'phpMyAdmin', 'Adminer'][i],
          url: 'https://example.com', type: 'link' as const, status: 'online' as const, children: [],
        })),
      },
    ],
  },
  {
    id: 'g2', name: '我的工具',
    items: [
      { id: 'm5', title: 'IP 检测', url: 'https://ip.example.com', description: '出口 IP 与纯净度', type: 'link', status: 'online', children: [] },
      { id: 'm6', title: 'SIM 指南', url: 'https://sim.example.com', description: 'SIM 使用指南', type: 'link', status: 'offline', children: [] },
      { id: 'm7', title: '二维码工具', url: 'https://qr.example.com', description: '二维码生成', type: 'link', status: 'online', children: [] },
      { id: 'm8', title: '博客', url: 'https://blog.example.com', description: 'GeekNav', type: 'link', status: 'online', children: [] },
    ],
  },
]
