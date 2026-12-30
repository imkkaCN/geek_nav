/**
 * 与 apps/api 的真实接口对齐（2026-12-24 盘点后定稿，以 api 实际 DTO 为准）：
 *
 * GET  /api/groups                 -> { groups: NavGroupDto[] }（含 items + folders[].items）
 * POST/PATCH/DELETE /api/groups[/:id]、/api/items[/:id]、/api/folders[/:id]
 * POST /api/{groups,items,folders}/:id/hide、DELETE 同路径（个人隐藏公共）
 * GET  /api/auth/me                -> { user: AuthUser } | 401
 * POST /api/auth/email/send-code   { email } -> { ok, expiresInSec } | 503 EMAIL_NOT_CONFIGURED
 * POST /api/auth/email/login       { email, code } -> { user }
 * GET  /api/auth/google            302 跳转 OAuth | 503 GOOGLE_NOT_CONFIGURED
 * GET  /api/auth/providers         -> { password: {configured}, username: false, emailCode/google/github/passkey: {configured} }
 * PATCH /api/users/me              { nickname?, avatarUrl?, bio? } -> { user }
 * POST /api/users/me/password      { currentPassword, newPassword }
 * GET/POST/PATCH/DELETE /api/{prompts,skills,notes,todos}[/:id]（+ /reorder、/:id/hide）
 * GET/POST/PATCH/DELETE /api/servers[/:id]（凭据只写，响应只有 hasSecret 等布尔）
 * GET  /api/docker/{containers,images,volumes,networks,compose-stacks}?serverId=
 * GET  /api/monitor/servers、/api/monitor/servers/:id/metrics、/api/terminal/servers/:id/session
 * 鉴权：同域 cookie session（fetch credentials: 'include'）。
 * 错误体：{ code?, message, statusCode }，message 可能是校验错误数组。
 */
export type Visibility = 'public' | 'private'
export type UserRole = 'admin' | 'user'

export interface AuthUser {
  id: number
  username: string | null
  email: string | null
  nickname: string
  role: UserRole
  avatarUrl: string | null
  bio: string | null
  createdAt: string
  hasPassword?: boolean
  hasGoogle?: boolean
  hasGithub?: boolean
}

export interface AuthProviders {
  password: { configured: boolean }
  username: boolean
  emailCode: { configured: boolean }
  google: { configured: boolean }
  github: { configured: boolean }
  passkey: { configured: boolean }
  oidc?: { configured: boolean; accountUrl?: string | null; displayName?: string }
  registerEnabled?: boolean
}

/** ---- nav wire DTO（api 原样） ---- */
export interface NavItemDto {
  id: number
  groupId: number
  title: string
  url: string
  lanUrl: string | null
  description: string | null
  iconUrl: string | null
  visibility: Visibility
  ownerId: number | null
  sort: number
}
export interface NavFolderDto {
  id: number
  groupId: number
  /** 父文件夹ID，null=分组根层；folders 为子文件夹（多层嵌套，空文件夹也在） */
  parentId: number | null
  name: string
  description: string | null
  icon: string | null
  visibility: Visibility
  ownerId: number | null
  sort: number
  items: NavItemDto[]
  folders: NavFolderDto[]
}
export interface NavGroupDto {
  id: number
  name: string
  icon: string | null
  visibility: Visibility
  ownerId: number | null
  sort: number
  items: NavItemDto[]
  folders: NavFolderDto[]
}

/** ---- nav 视图模型（卡片组件用；由 api/nav.ts 从 DTO 映射，文件夹 -> type:'folder'） ---- */
export type ItemStatus = 'online' | 'offline' | 'unknown'
export interface NavItem {
  id: string
  groupId?: string
  /** 文件夹专用：父文件夹 id（'folder-<id>'），根层为 null */
  parentId?: string | null
  title: string
  url: string
  lanUrl?: string
  description?: string
  icon?: string
  type: 'link' | 'folder'
  status: ItemStatus
  /** 文件夹内的链接（链接本身为空数组） */
  children: NavItem[]
  /** 子文件夹（多层嵌套；链接为空数组） */
  folders: NavItem[]
  visibility?: Visibility
  ownerId?: number | null
  sort?: number
}
export interface NavGroup {
  id: string
  name: string
  icon?: string
  items: NavItem[]
  visibility?: Visibility
  ownerId?: number | null
  sort?: number
}

/** ---- 个人内容四件套 ---- */
interface OwnedContent {
  id: number
  visibility: Visibility
  ownerId: number | null
  sort: number
  title: string
  createdAt: string
  updatedAt: string
}
export interface PromptDto extends OwnedContent {
  content: string
  category: string | null
  tags: string | null
}
export interface SkillDto extends OwnedContent {
  name: string | null
  content: string
  description: string | null
  sourceUrl: string | null
  licenseUrl: string | null
  importHash: string | null
  importCommit: string | null
  importPackageHash?: string | null
  version: string | null
  tags: string | null
}
export interface NoteDto extends OwnedContent {
  /** 列表摘要模式下无 content，只有 excerpt；详情/full=1 才有全文 */
  content?: string
  excerpt?: string
  pinned: boolean
  remindAt: string | null
  categoryId: number | null
  tags: string | null
  lastVerifiedAt: string | null
  sourcePath: string | null
}
export interface NoteCategoryDto {
  id: number
  ownerId: number
  parentId: number | null
  name: string
  sort: number
  noteCount: number
  children: NoteCategoryDto[]
  createdAt: string
  updatedAt: string
}
export interface ApiTokenDto {
  id: number
  ownerId: number
  name: string
  scopes: string
  expiresAt: string | null
  lastUsedAt: string | null
  revokedAt: string | null
  createdAt: string
}
export interface TodoDto extends OwnedContent {
  description: string | null
  done: boolean
  dueAt: string | null
  /** 到期提醒提前分钟数：null 不提醒，0 到期时，10/60/1440 提前 */
  remindBeforeMin: number | null
  remindedAt: string | null
  priority: 'low' | 'normal' | 'high'
}

/** ---- 服务器（响应永不含凭据明文/密文） ---- */
export interface ServerDto {
  id: number
  name: string
  host: string
  port: number
  connType: 'agent' | 'ssh' | 'docker_tcp_tls' | 'docker_socket'
  sshUser: string | null
  tags?: string | null
  sshPort: number
  authType: 'password' | 'key' | 'none'
  status: 'online' | 'offline' | 'unknown'
  lastSeenAt: string | null
  hasSecret: boolean
  hasDockerTls: boolean
  /** hasDockerTls 别名（第四阶段起 UI 用此名）：只回布尔，证书永不回显 */
  hasTls: boolean
  composeDirs: string | null
  sshHostKey: string | null
  /** 混合连接：ssh 型同时带 dockerHost 时 Docker 走 TCP+TLS */
  dockerHost: string | null
  dockerPort: number
  hybrid: boolean
  enableDocker: boolean
  enableMonitor: boolean
  /** Agent 能力分级：只读/写/终端三个独立开关（默认关，默认只监控） */
  agentDockerRead: boolean
  agentDockerWrite: boolean
  agentTerminal: boolean
  agentVersion: string | null
  agentHostname: string | null
  agentOs: string | null
  agentArch: string | null
  agentDockerAvailable: boolean
  agentConnectedAt: string | null
  sortOrder: number
  hasAgentToken: boolean
  createdAt: string
  updatedAt: string
}
export interface ServerInput {
  name?: string
  host?: string
  port?: number
  connType?: ServerDto['connType']
  sshUser?: string
  sshPort?: number
  authType?: ServerDto['authType']
  /** 只写：提交后永不回传 */
  secret?: string
  dockerTlsCa?: string
  dockerTlsCert?: string
  dockerTlsKey?: string
  composeDirs?: string
  sshHostKey?: string
  dockerHost?: string
  dockerPort?: number
  enableDocker?: boolean
  enableMonitor?: boolean
  agentDockerRead?: boolean
  agentDockerWrite?: boolean
  agentTerminal?: boolean
  sortOrder?: number
  clearSecret?: boolean
}
