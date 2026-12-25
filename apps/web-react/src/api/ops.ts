import { apiFetch, jsonBody } from './client'
import type { ServerDto } from './types'

/**
 * Docker/监控/终端客户端（第五阶段补齐写操作与终端）：
 * - 只读列表 meta 带 writeEnabled/terminalEnabled/mock（后端门控状态），
 *   前端据此禁用写按钮并友好提示；服务端仍强制校验（403 OPS_WRITE_DISABLED 等）。
 * - 写操作必须 confirm:true，全部审计；默认禁用。
 * - 终端 WS：/api/terminal/ws?serverId=&containerId=&shell=（shell 白名单 sh/bash/ash/zsh）。
 */
export interface DockerListResult {
  configured: boolean
  code?: string
  message?: string
  mock?: boolean
  writeEnabled?: boolean
  terminalEnabled?: boolean
  /** Agent 型能力状态：写按钮 = 全局写开关 + agentDockerWrite 都开才可用 */
  readOnly?: boolean
  readOnlyReason?: string | null
  agentOnline?: boolean | null
  agentDockerRead?: boolean | null
  agentDockerWrite?: boolean | null
  agentTerminal?: boolean | null
  agentCapabilities?: { monitor: boolean; dockerRead: boolean; dockerWrite: boolean; terminal: boolean } | null
  globalWriteEnabled?: boolean
  globalTerminalEnabled?: boolean
  agentDockerAvailable?: boolean | null
  agentVersion?: string | null
  scanNote?: string
  scanDirs?: string[]
  scannedAt?: string
  capabilities?: { deploy: boolean; scan: boolean; edit?: boolean; create?: boolean }
  server?: { id: number; name: string; connType: string }
  [kind: string]: unknown
}
const dockerList = (kind: string, serverId?: number) =>
  apiFetch<DockerListResult>(`/docker/${kind}${serverId ? `?serverId=${serverId}` : ''}`)

export interface ContainerRow {
  id: string; shortId?: string; name: string; image?: string
  state?: string; status?: string; createdAt?: string | null
  ports?: Array<{ privatePort: number; publicPort: number | null; type: string; ip?: string | null }>
  compose?: { project: string; service: string | null } | null
  [k: string]: unknown
}
export interface ComposeStackRow {
  id: number | null; name: string; workingDir?: string | null
  configFiles?: string[]; services?: string[]; source?: string
  status?: string; deployable?: boolean; editable?: boolean; deployed?: boolean
  runningCount?: number; totalCount?: number
  containers?: Array<{ id: string; name: string; service: string | null; state: string }>
  [k: string]: unknown
}

export interface MonitorMetrics {
  source?: string; ts?: string
  cpuPct?: number | null; memUsedMb?: number | null; memTotalMb?: number | null
  diskUsedMb?: number | null; diskTotalMb?: number | null
  load1?: number | null; uptimeSec?: number | null
  containerRunning?: number | null; containerTotal?: number | null
  hostname?: string | null; netRxBytes?: number | null; netTxBytes?: number | null; netRxBps?: number | null; netTxBps?: number | null; load5?: number | null; load15?: number | null; swapUsedMb?: number | null; swapTotalMb?: number | null; tcpConnCount?: number | null; udpConnCount?: number | null; processCount?: number | null; platform?: string | null; arch?: string | null; cpuModel?: string | null; cpuCores?: number | null
  summary?: { cpuPct?: number | null; memPct?: number | null; diskPct?: number | null } | null
}
export interface MonitorHistoryPoint {
  ts: string; cpuPct?: number | null; memUsedMb?: number | null; memTotalMb?: number | null
  diskUsedMb?: number | null; diskTotalMb?: number | null; load1?: number | null; netRxBytes?: number | null; netTxBytes?: number | null
  /** 聚合点样本数 / 速率（原始点 samples=1） */
  samples?: number; netRxBps?: number | null; netTxBps?: number | null
}
export type MonitorRange = '1h' | '6h' | '24h' | '7d' | '30d' | '1y'
/** 监控数据保留期（天）：原始 → 5 分钟聚合 → 1 小时聚合，超期自动清理 */
export interface RetentionConfig {
  rawDays: number; m5Days: number; h1Days: number
  defaults: { rawDays: number; m5Days: number; h1Days: number }
  limits: Record<'rawDays' | 'm5Days' | 'h1Days', [number, number]>
}
export interface RetentionUsage {
  serverCount: number
  tables: Array<{ key: string; label: string; rows: number; bytesEst: number }>
  totalRows: number; totalBytesEst: number
  estimated: boolean; method: string; note: string
}
export type MonitorServer = ServerDto & {
  online: boolean; metrics: MonitorMetrics | null; code?: string; message?: string; history?: Array<number | { ts: string | null; cpuPct: number; memPct?: number | null; diskPct?: number | null; load1?: number | null; netRxBps?: number | null; netTxBps?: number | null }>
}


export interface ComposeFiles {
  stackId: number; name: string; workingDir: string
  composePath: string; envPath: string
  composeContent: string; envContent: string; envExists: boolean
  mock?: boolean; editable?: boolean
}
export interface ComposeSaveResult {
  ok: boolean; saved?: boolean; created?: boolean; mock?: boolean
  stackId: number; name: string; workingDir: string
  backups?: string[]; deployOk?: boolean; output?: string; message?: string
}
export interface ContainerDetail {
  id: string; name: string; image?: string; imageName?: string | null
  createdAt?: string | null; restartCount?: number
  state?: { status?: string | null; running?: boolean; startedAt?: string | null; health?: string | null; exitCode?: number | null }
  config?: {
    hostname?: string | null; user?: string | null; workingDir?: string | null
    cmd?: string[] | null; entrypoint?: string[] | null
    labels?: Record<string, string>
    compose?: { project: string; service: string | null; workingDir: string | null } | null
    env?: Array<{ key: string; value: string; masked: boolean }>
  }
  hostConfig?: { restartPolicy?: string | null; networkMode?: string | null; privileged?: boolean }
  ports?: Array<{ containerPort: string; hostIp: string | null; hostPort: string | null }>
  mounts?: Array<{ type: string; name: string | null; source: string | null; destination: string; rw: boolean }>
  networks?: Array<{ name: string; ipAddress: string | null; gateway: string | null }>
}

export type ContainerAction = 'start' | 'stop' | 'restart'
export interface TerminalSessionInfo {
  server: ServerDto; enabled: boolean; mock?: boolean; wsPath: string
  shells?: string[]; shell?: string | null; writeEnabled?: boolean; code?: string; message?: string
  agentTerminal?: boolean | null; agentOnline?: boolean | null
}
export interface AuditLog {
  id: number; action: string; targetType: string; targetId: string
  serverId: number | null; result: string; detail: string | null; createdAt: string
}

export const opsApi = {
  containers: (serverId?: number) => dockerList('containers', serverId),
  images: (serverId?: number) => dockerList('images', serverId),
  volumes: (serverId?: number) => dockerList('volumes', serverId),
  networks: (serverId?: number) => dockerList('networks', serverId),
  composeStacks: (serverId?: number) => dockerList('compose-stacks', serverId),
  containerLogs: (containerId: string, serverId: number, tail = 200) =>
    apiFetch<{ containerId: string; tail: number; lines: string[]; mock?: boolean }>(
      `/docker/containers/${encodeURIComponent(containerId)}/logs?serverId=${serverId}&tail=${tail}`),
  /** 写操作：confirm 必须 true；后端禁用时 403 OPS_WRITE_DISABLED */
  containerAction: (containerId: string, action: ContainerAction, serverId: number, timeoutSec?: number) =>
    apiFetch<{ ok: true; mock?: boolean; action: string }>(
      `/docker/containers/${encodeURIComponent(containerId)}/${action}`,
      { method: 'POST', ...jsonBody({ serverId, confirm: true, ...(timeoutSec != null ? { timeoutSec } : {}) }) }),
  composeDeploy: (stackId: number, serverId: number, pull: boolean) =>
    apiFetch<{ ok: true; mock?: boolean; name: string; workingDir: string; output: string }>(
      `/docker/compose-stacks/${stackId}/deploy`,
      { method: 'POST', ...jsonBody({ serverId, confirm: true, pull }) }),
  composeFiles: (stackId: number, serverId: number) =>
    apiFetch<ComposeFiles>(`/docker/compose-stacks/${stackId}/files?serverId=${serverId}`),
  composeValidate: (serverId: number, composeContent: string, envContent?: string) =>
    apiFetch<{ ok: boolean; stage: string; errors: string[]; mock?: boolean }>(
      '/docker/compose-validate', { method: 'POST', ...jsonBody({ serverId, composeContent, envContent }) }),
  composeSave: (stackId: number, serverId: number, composeContent: string, envContent: string, deploy: boolean) =>
    apiFetch<ComposeSaveResult>(`/docker/compose-stacks/${stackId}/files`,
      { method: 'PUT', ...jsonBody({ serverId, confirm: true, composeContent, envContent, deploy }) }),
  composeCreate: (body: { serverId: number; parentDir: string; name: string; template: string; composeContent: string; envContent: string; deploy: boolean }) =>
    apiFetch<ComposeSaveResult>('/docker/compose-stacks',
      { method: 'POST', ...jsonBody({ ...body, confirm: true }) }),
  containerDetail: (containerId: string, serverId: number) =>
    apiFetch<{ container: ContainerDetail }>(
      `/docker/containers/${encodeURIComponent(containerId)}?serverId=${serverId}`),
  monitorServers: () =>
    apiFetch<{ configured: boolean; code?: string; servers: MonitorServer[] }>('/monitor/servers'),
  collectMetrics: (serverId: number) =>
    apiFetch<{ ok: true; mock?: boolean; source: string; metrics: MonitorMetrics }>(
      `/monitor/servers/${serverId}/collect`, { method: 'POST' }),
  monitorMetrics: (serverId: number, range: MonitorRange = '24h') =>
    apiFetch<{ server: ServerDto; online: boolean; metrics: MonitorMetrics | null; code?: string; message?: string; range: string; source: 'raw' | 'm5' | 'h1'; history?: MonitorHistoryPoint[] }>(
      `/monitor/servers/${serverId}/metrics?range=${range}`),
  retention: () => apiFetch<RetentionConfig>('/monitor/retention'),
  saveRetention: (body: { rawDays: number; m5Days: number; h1Days: number }) =>
    apiFetch<RetentionConfig>('/monitor/retention', { method: 'PUT', ...jsonBody(body) }),
  retentionUsage: () => apiFetch<RetentionUsage>('/monitor/retention/usage'),
  terminalSession: (serverId: number, containerId?: string) =>
    apiFetch<TerminalSessionInfo>(
      `/terminal/servers/${serverId}/session${containerId ? `?containerId=${encodeURIComponent(containerId)}` : ''}`),
  audit: (limit = 50) => apiFetch<{ logs: AuditLog[] }>(`/ops/audit?limit=${limit}`),
}

/**
 * 写操作+终端开启命令（在部署目录整段粘贴执行一条）：
 * 把两行开关写进栈 .env（先删旧行防重复/旧 false 残留）并重启单容器。
 * 禁用提示里原样展示 + 一键复制，不只甩变量名。
 */
export const OPS_ENABLE_COMMAND =
  "cd /opt/stacks/geeknav && sed -i '/^OPS_WRITE_ENABLED=/d;/^OPS_TERMINAL_ENABLED=/d' .env" +
  " && printf 'OPS_WRITE_ENABLED=true\\nOPS_TERMINAL_ENABLED=true\\n' >> .env && docker compose up -d"

/** 后端门控错误码 → 友好中文（UI 统一展示，不把英文码甩给用户） */
export function opsFriendlyError(code: string | undefined, fallback: string): string {
  switch (code) {
    case 'OPS_WRITE_DISABLED': return '写操作已被服务端禁用（默认关闭）。开启命令见 Docker 页横幅，可一键复制到部署机执行。'
    case 'TERMINAL_DISABLED': return '终端已被服务端禁用（默认关闭）。开启命令见本页横幅，可一键复制到部署机执行。'
    case 'NO_SHELL': return '该容器无 shell（镜像里没有 sh/bash/ash/zsh，如 scratch 精简镜像），无法打开终端。可改看「日志」。'
    case 'FEATURE_DISABLED': return '该功能在你的功能开关里是关闭的，请先在右上角齿轮菜单里打开。'
    case 'CONFIRM_REQUIRED': return '写操作需要二次确认，请重试并确认。'
    case 'COMPOSE_DEPLOY_UNSUPPORTED':
    case 'COMPOSE_SSH_REQUIRED': return '需补 SSH：个人中心编辑服务器填 SSH 用户（及凭据）后，即可编辑/新建/部署 Compose。Docker TCP+TLS 只能操作容器。'
    case 'COMPOSE_VALIDATE_FAILED': return fallback
    case 'COMPOSE_DIR_NOT_EMPTY': return fallback
    case 'COMPOSE_PARENT_NOT_FOUND': return fallback
    case 'COMPOSE_STACK_NOT_FOUND': return 'Compose 栈不存在或已变化，请先刷新栈列表再部署。'
    case 'AGENT_READ_ONLY': return 'Agent 仅放行只读查看与容器启停/重启，其余 Docker 操作不执行。'
    case 'AGENT_DOCKER_READ_DISABLED': return '该服务器未开启 Agent 只读 Docker 能力（默认只监控）：在个人中心编辑该服务器，打开「Docker 只读」后再试。'
    case 'AGENT_DOCKER_WRITE_DISABLED': return '该服务器未开启 Agent Docker 写能力（默认关）：在个人中心编辑该服务器，打开「Docker 写」后再试（启停容器、Compose 编辑/部署都靠它）。'
    case 'AGENT_TERMINAL_DISABLED': return '该服务器未开启 Agent 终端能力（默认关）：在个人中心编辑该服务器，打开「终端」后再试。'
    case 'AGENT_PATH_FORBIDDEN': return fallback
    case 'COMPOSE_CLI_UNAVAILABLE': return fallback
    case 'AGENT_OFFLINE': return 'Agent 不在线：确认被管机器上的 geeknav-agent 正在运行，且能直连 nav 的直连地址（不能走 CDN 域名）。'
    case 'AGENT_BUSY': return 'Agent 命令并发已满，稍后再试。'
    case 'AGENT_CMD_TIMEOUT': return 'Agent 命令超时（30 秒），稍后重试或检查被管机器负载。'
    case 'NO_SERVER': return '尚未添加服务器，请先添加服务器。'
    default: return fallback
  }
}
