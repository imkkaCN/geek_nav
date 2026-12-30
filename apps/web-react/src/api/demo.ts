import type { ContainerRow, ComposeStackRow, MonitorServer } from './ops'
import type { NoteCategoryDto, NoteDto, ServerDto } from './types'

/**
 * 引导演示数据：只在引导进行中、未登录或页面无真实数据时由页面注入渲染，
 * 纯前端内存，不写后端、不落 localStorage。结构对齐各页现有 DTO/行类型，
 * 复用原渲染组件。导航分组演示数据在 mock.ts（mockGroups）。
 */
const now = new Date().toISOString()
const baseServer = (id: number, name: string, host: string): ServerDto => ({
  id, name, host, port: 22, connType: 'agent', sshUser: null, sshPort: 22,
  authType: 'none', status: 'online', lastSeenAt: now, hasSecret: false,
  hasDockerTls: false, hasTls: false, composeDirs: '/opt/stacks', sshHostKey: null,
  dockerHost: null, dockerPort: 2376, hybrid: false, enableDocker: true,
  enableMonitor: true, agentDockerRead: true, agentDockerWrite: true,
  agentTerminal: true, agentVersion: '演示', agentHostname: host, agentOs: 'linux',
  agentArch: 'amd64', agentDockerAvailable: true, agentConnectedAt: now,
  sortOrder: id, hasAgentToken: true, createdAt: now, updatedAt: now,
})

export const demoServers: ServerDto[] = [
  baseServer(-1, '家庭服务器', 'nas.home.lan'),
  baseServer(-2, '云服务器 · 东京', 'tokyo.example.com'),
]

export const demoContainers: ContainerRow[] = [
  { id: 'demo-c1', name: 'geeknav', image: 'geek_nav:latest', state: 'running', status: 'Up 3 days (healthy)', ports: [{ privatePort: 2027, publicPort: 2027, type: 'tcp' }], compose: { project: 'geeknav', service: 'web' } },
  { id: 'demo-c2', name: 'blog', image: 'halo:2.28', state: 'running', status: 'Up 3 days (healthy)', ports: [{ privatePort: 8090, publicPort: 8090, type: 'tcp' }], compose: { project: 'blog', service: 'halo' } },
  { id: 'demo-c3', name: 'mysql', image: 'mysql:5.7', state: 'running', status: 'Up 12 days', ports: [{ privatePort: 3306, publicPort: null, type: 'tcp' }], compose: { project: 'db', service: 'mysql' } },
  { id: 'demo-c4', name: 'qbittorrent', image: 'qbittorrent:latest', state: 'exited', status: 'Exited (0) 2 hours ago', ports: [{ privatePort: 8080, publicPort: 8080, type: 'tcp' }], compose: { project: 'qb', service: 'qb' } },
]

export const demoStacks: ComposeStackRow[] = [
  { id: -1, name: 'geeknav', workingDir: '/opt/stacks/geeknav', services: ['web'], status: '运行中', deployable: true, editable: true, deployed: true, runningCount: 1, totalCount: 1 },
  { id: -2, name: 'blog', workingDir: '/opt/stacks/blog', services: ['halo'], status: '运行中', deployable: true, editable: true, deployed: true, runningCount: 1, totalCount: 1 },
  { id: -3, name: 'db', workingDir: '/opt/stacks/db', services: ['mysql', 'redis'], status: '运行中', deployable: true, editable: true, deployed: true, runningCount: 2, totalCount: 2 },
]

const hist = (base: number) => Array.from({ length: 24 }, (_, i) => ({
  ts: new Date(Date.now() - (23 - i) * 3600_000).toISOString(),
  cpuPct: Math.round(base + Math.sin(i / 3) * 8), memPct: 32, diskPct: 48,
}))

export const demoMonitorServers: MonitorServer[] = [
  {
    ...demoServers[0], online: true, history: hist(24),
    metrics: {
      ts: now, cpuPct: 24.6, memUsedMb: 18432, memTotalMb: 65536,
      diskUsedMb: 5_800_000, diskTotalMb: 12_000_000, load1: 0.83,
      uptimeSec: 37 * 86400, containerRunning: 21, containerTotal: 24,
      hostname: 'home-server', netRxBps: 571_000, netTxBps: 325_000,
      netRxBytes: 85_600_000_000, netTxBytes: 41_900_000_000,
    },
  },
  {
    ...demoServers[1], online: true, history: hist(12),
    metrics: {
      ts: now, cpuPct: 12.5, memUsedMb: 1433, memTotalMb: 4096,
      diskUsedMb: 18_000, diskTotalMb: 60_000, load1: 0.21,
      uptimeSec: 92 * 86400, containerRunning: 3, containerTotal: 3,
      hostname: 'tokyo', netRxBps: 96_000, netTxBps: 54_000,
      netRxBytes: 9_600_000_000, netTxBytes: 5_400_000_000,
    },
  },
]

/** 内容四页演示行（结构对齐 ContentPage 的 Row） */
export interface DemoContentRow {
  id: number; title: string; visibility: 'public' | 'private'; ownerId: number | null
  sort: number; content?: string; description?: string | null; category?: string | null
  tags?: string | null; name?: string | null; sourceUrl?: string | null
  version?: string | null; pinned?: boolean; remindAt?: string | null
  done?: boolean; dueAt?: string | null; priority?: 'low' | 'normal' | 'high'
  updatedAt?: string
}
const row = (id: number, title: string, extra: Partial<DemoContentRow>): DemoContentRow => ({
  id, title, visibility: 'private', ownerId: -1, sort: id, updatedAt: now, ...extra,
})

export const demoContent: Record<'prompts' | 'skills' | 'todos', DemoContentRow[]> = {
  prompts: [
    row(-1, '去 AI 味改写', { category: '写作', tags: '中文', content: '把下面文字改得像真人写的：短句、口语、删掉套话和排比。' }),
    row(-2, '代码审查', { category: '开发', visibility: 'public', ownerId: null, content: '审查这段代码：先说最严重的问题，再给最小改法。' }),
    row(-3, '博客选题', { category: '写作', content: '结合家庭实验室日常，给 5 个能引发共鸣的选题。' }),
  ],
  skills: [
    row(-1, '前端三层 UI 规范', { name: 'frontend_three_layer_ui', version: 'v1.2', tags: '前端', description: '做站默认遵守的 UI 规范：黑白灰、组件库优先。', content: '# 前端三层 UI 规范\n…' }),
    row(-2, '中文去 AI 味', { name: 'humanizer-zh', tags: '写作', description: '发布前强制过一遍，去掉 AI 腔。', content: '# humanizer-zh\n…' }),
    row(-3, '免登录读 X', { name: 'muse-xkit', tags: '工具', visibility: 'public', ownerId: null, description: '读帖、评论、搜索，不用登录。', content: '# muse-xkit\n…' }),
  ],
  todos: [
    row(-1, '看一遍全站功能引导', { priority: 'high', dueAt: now, description: '演示待办，登录后换成你自己的。' }),
    row(-2, '给家庭服务器做一次备份检查', { priority: 'normal' }),
    row(-3, '整理书签分组', { priority: 'low', done: true }),
  ],
}

export const demoNoteCats: NoteCategoryDto[] = [
  { id: -1, ownerId: -1, parentId: null, name: '运维手册', sort: 1, noteCount: 2, children: [], createdAt: now, updatedAt: now },
  { id: -2, ownerId: -1, parentId: null, name: '项目', sort: 2, noteCount: 1, children: [], createdAt: now, updatedAt: now },
]
export const demoNotes: NoteDto[] = [
  { id: -1, title: '家庭网络拓扑', excerpt: 'PVE、docker-prod、旁路由各司其职，入口只有一个。', content: '# 家庭网络拓扑\n\n演示条目。', pinned: true, remindAt: null, categoryId: -1, tags: '运维', lastVerifiedAt: null, sourcePath: null, visibility: 'private', ownerId: -1, sort: 1, createdAt: now, updatedAt: now },
  { id: -2, title: '发布流程', excerpt: 'develop 先上测试站验证，正式版手动打 tag。', content: '# 发布流程\n\n演示条目。', pinned: false, remindAt: null, categoryId: -2, tags: '项目', lastVerifiedAt: null, sourcePath: null, visibility: 'private', ownerId: -1, sort: 2, createdAt: now, updatedAt: now },
  { id: -3, title: '故障排查清单', excerpt: '先看状态点，再看容器日志，最后看告警通道。', content: '# 故障排查\n\n演示条目。', pinned: false, remindAt: null, categoryId: -1, tags: '运维,排障', lastVerifiedAt: null, sourcePath: null, visibility: 'private', ownerId: -1, sort: 3, createdAt: now, updatedAt: now },
]
