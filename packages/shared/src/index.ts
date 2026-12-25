// Shared types — web/api 共用 DTO 类型（与 apps/api 实际接口一致），勿在此放运行时逻辑。
export type Visibility = 'public' | 'private';
export type UserRole = 'admin' | 'user';
export interface PublicUser {
  id: number; email: string; nickname: string; role: UserRole;
  avatarUrl: string | null; bio: string | null; createdAt: string;
}
export interface NavItemDto {
  id: number; groupId: number; title: string; url: string;
  description: string | null; iconUrl: string | null;
  visibility: Visibility; ownerId: number | null; sort: number;
}
export interface NavFolderDto {
  id: number; groupId: number; name: string; icon: string | null;
  visibility: Visibility; ownerId: number | null; sort: number; items: NavItemDto[];
}
export interface NavGroupDto {
  id: number; name: string; icon: string | null;
  visibility: Visibility; ownerId: number | null; sort: number;
  items: NavItemDto[]; folders: NavFolderDto[];
}
interface OwnedContentDto {
  id: number; visibility: Visibility; ownerId: number | null; sort: number;
  title: string; createdAt: string; updatedAt: string;
}
export interface PromptDto extends OwnedContentDto { content: string; category: string | null; tags: string | null; }
export interface SkillDto extends OwnedContentDto {
  content: string; description: string | null; sourceUrl: string | null;
  version: string | null; tags: string | null;
}
export interface NoteDto extends OwnedContentDto { content: string; pinned: boolean; remindAt: string | null; }
export interface TodoDto extends OwnedContentDto {
  description: string | null; done: boolean; dueAt: string | null;
  priority: 'low' | 'normal' | 'high';
}
/** 服务器响应永不含凭据明文/密文，只有 has* 布尔 */
export interface ServerDto {
  id: number; name: string; host: string; port: number;
  connType: 'ssh' | 'docker_tcp_tls' | 'docker_socket'; sshUser: string | null;
  authType: 'password' | 'key' | 'none';
  status: 'online' | 'offline' | 'unknown'; lastSeenAt: string | null;
  hasSecret: boolean; hasDockerTls: boolean; hasAgentToken: boolean;
  composeDirs: string | null; sshHostKey: string | null;
  createdAt: string; updatedAt: string;
}

/** ---- 第三阶段：功能开关 / Docker / 监控 / 审计（与 apps/api 实际接口一致） ---- */
export type FeatureKey = 'docker' | 'monitor' | 'prompts' | 'skills' | 'notes' | 'todos' | 'terminal';
export type UserFeatures = Record<FeatureKey, boolean>;
export interface DockerContainerDto {
  id: string; shortId: string; name: string; image: string; state: string; status: string;
  createdAt: string | null;
  ports: { privatePort: number; publicPort: number | null; type: string; ip: string | null }[];
  labels: Record<string, string>;
  compose: { project: string; service: string | null; workingDir: string | null; configFiles: string | null } | null;
}
export interface ComposeStackDto {
  id: number | null; name: string; workingDir: string; configFiles: string[];
  services: string[]; source: 'labels' | 'scan' | 'both'; deployable: boolean;
  containers: { id: string; name: string; service: string | null; state: string }[];
}
export interface MetricSummaryDto {
  cpuPct: number | null; memPct: number | null; diskPct: number | null;
  load1: number | null; uptimeSec: number | null;
  containerRunning: number | null; containerTotal: number | null;
}
export interface LatestMetricsDto {
  source: 'agent' | 'ssh' | 'summary'; ts: string;
  cpuPct?: number | null; memUsedMb?: number | null; memTotalMb?: number | null;
  diskUsedMb?: number | null; diskTotalMb?: number | null;
  load1?: number | null; load5?: number | null; load15?: number | null;
  netRxBytes?: number | null; netTxBytes?: number | null; uptimeSec?: number | null;
  hostname?: string | null; cpuCores?: number | null;
  summary: MetricSummaryDto;
}
export interface AuditLogDto {
  id: number; action: string; targetType: string; targetId: string | null;
  serverId: number | null; result: 'ok' | 'denied' | 'error' | 'disabled';
  detail: string | null; createdAt: string;
}
