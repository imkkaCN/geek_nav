import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';
import { Visibility } from './nav.entity';

/**
 * 个人内容四件套（prompts/skills/notes/todos）+ servers。
 * 可见性约定（与 ARCHITECTURE §2.3 一致）：visibility='public' 时 owner_id 为 NULL，
 * 只有管理员可建/改公共；private 时 owner_id=本人。公共可被个人隐藏（user_hidden_public）。
 * 字符串索引列均 ≤191（utf8mb4 / MySQL 5.7 索引长度安全线），长文本不建索引。
 */
abstract class OwnedContent {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ type: 'varchar', length: 16, default: 'private', comment: '可见性(public公共/private私有)' }) visibility: Visibility;
  @Column({ name: 'owner_id', type: 'int', nullable: true, comment: '所有者用户ID(公共内容为空)' }) ownerId: number | null;
  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'owner_id' }) owner: User | null;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

@Entity({ name: 'prompts', comment: '提示词' })
@Index(['visibility', 'sort'])
@Index(['ownerId', 'sort'])
export class Prompt extends OwnedContent {
  @Column({ type: 'varchar', length: 255, comment: '提示词标题' }) title: string;
  // MySQL 迁移建 MEDIUMTEXT；实体用 text 兼容 SQLite（better-sqlite3 不支持 mediumtext）
  @Column({ type: 'text', comment: '提示词正文' }) content: string;
  @Column({ type: 'varchar', length: 64, nullable: true, comment: '分类' }) category: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true, comment: '标签(逗号分隔)' }) tags: string | null;
}

@Entity({ name: 'skills', comment: '技能' })
@Index(['visibility', 'sort'])
@Index(['ownerId', 'sort'])
export class Skill extends OwnedContent {
  /** 现网 hn_skills.name（技能标识名，如 example-skill），与 title 分开承接 */
  @Column({ type: 'varchar', length: 100, nullable: true, comment: '技能标识名' }) name: string | null;
  @Column({ type: 'varchar', length: 255, comment: '技能标题' }) title: string;
  @Column({ type: 'text', comment: '技能正文(Markdown)' }) content: string;
  /** 现网 description 上限 1000，放宽到 1000 避免迁移截断 */
  @Column({ type: 'varchar', length: 1000, nullable: true, comment: '技能描述' }) description: string | null;
  @Column({ name: 'source_url', type: 'varchar', length: 2048, nullable: true, comment: '来源链接' }) sourceUrl: string | null;
  @Column({ name: 'license_url', type: 'varchar', length: 2048, nullable: true, comment: '许可证链接(开源导入时记录)' }) licenseUrl: string | null;
  /** 开源导入时的内容 SHA-256：检查更新对比上游、判断本地是否改过都靠它 */
  @Column({ name: 'import_hash', type: 'varchar', length: 64, nullable: true, comment: '导入时内容哈希(SHA-256)' }) importHash: string | null;
  @Column({ name: 'import_commit', type: 'varchar', length: 40, nullable: true, comment: '导入时上游commit(GitHub)' }) importCommit: string | null;
  /** 整包哈希（全部文件 path:hash 集合的 SHA-256）：更新对比整包、判断本地文件是否改过 */
  @Column({ name: 'import_package_hash', type: 'varchar', length: 64, nullable: true, comment: '导入时整包哈希(SHA-256)' }) importPackageHash: string | null;
  @Column({ type: 'varchar', length: 32, nullable: true, comment: '版本号' }) version: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true, comment: '标签(逗号分隔)' }) tags: string | null;
}

/**
 * Skill 整包文件（scripts/references/assets 等源码）：私有存储，只经接口按 owner 校验读取，
 * 永不放公开静态目录。二进制文件只记录路径/大小/哈希，content 为空。
 * path 长 512 超 utf8mb4 唯一索引安全线，唯一性靠 (skill_id, path_hash)。
 */
@Entity({ name: 'skill_files', comment: 'Skill整包文件' })
@Index('IDX_skill_files_skill', ['skillId'])
@Index('UQ_skill_files_skill_path', ['skillId', 'pathHash'], { unique: true })
export class SkillFile {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'skill_id', type: 'int', comment: '所属Skill ID' }) skillId: number;
  @ManyToOne(() => Skill, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'skill_id' }) skill: Skill;
  @Column({ type: 'varchar', length: 512, comment: '相对路径(如scripts/run.py)' }) path: string;
  @Column({ name: 'path_hash', type: 'varchar', length: 64, comment: '路径SHA-256(唯一索引用)' }) pathHash: string;
  // 旧版文本内容列：2026-12-31 起文件本体落盘（storage_key 引用），此列迁移后清空保留兼容
  @Column({ type: 'text', nullable: true, comment: '旧版文本内容(已迁移落盘,新写入为空)' }) content: string | null;
  /** 内容寻址文件存储引用（SHA-256，文件在 DATA_DIR/skill-files）；二进制为空 */
  @Column({ name: 'storage_key', type: 'varchar', length: 80, nullable: true, comment: '文件存储引用(SHA-256)' }) storageKey: string | null;
  @Column({ type: 'int', default: 0, comment: '文件大小(字节)' }) size: number;
  @Column({ type: 'varchar', length: 80, comment: '内容哈希(SHA-256,大二进制为git:前缀)' }) hash: string;
  @Column({ name: 'is_binary', type: 'tinyint', width: 1, default: 0, comment: '是否二进制(1是/0否)' }) isBinary: boolean;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

@Entity({ name: 'notes', comment: '笔记' })
@Index(['visibility', 'sort'])
@Index(['ownerId', 'sort'])
@Index('IDX_notes_owner_category', ['ownerId', 'categoryId'])
@Index('UQ_notes_owner_source', ['ownerId', 'sourcePath'], { unique: true })
export class Note extends OwnedContent {
  @Column({ type: 'varchar', length: 255, comment: '条目标题' }) title: string;
  @Column({ type: 'text', comment: '条目正文(Markdown)' }) content: string;
  @Column({ type: 'tinyint', width: 1, default: 0, comment: '是否置顶(1是/0否)' }) pinned: boolean;
  @Column({ name: 'remind_at', type: 'datetime', precision: 6, nullable: true, comment: '提醒时间' }) remindAt: Date | null;
  /** 知识库分类（note_categories.id），空=未分类；分类删除时置空不删条目 */
  @Column({ name: 'category_id', type: 'int', nullable: true, comment: '知识库分类ID(空为未分类)' }) categoryId: number | null;
  @Column({ type: 'varchar', length: 255, nullable: true, comment: '标签(逗号分隔)' }) tags: string | null;
  /** 知识会过期：最后一次人工/Agent 核实内容仍正确的时间 */
  @Column({ name: 'last_verified_at', type: 'datetime', precision: 6, nullable: true, comment: '最后验证时间' }) lastVerifiedAt: Date | null;
  /** 导入来源路径（owner 内唯一），批量导入按它去重更新；手动建的条目为空 */
  @Column({ name: 'source_path', type: 'varchar', length: 191, nullable: true, comment: '导入来源路径(owner内唯一)' }) sourcePath: string | null;
}

/**
 * 知识库分类树：照抄文件夹模型（parent_id 自引用、深度上限 10、防环、空分类合法），
 * 但独立成表——folders 绑导航分组语义，硬塞会互相污染。分类一律私有（owner 隔离），无公共概念。
 */
@Entity({ name: 'note_categories', comment: '知识库分类' })
@Index('IDX_note_categories_owner_parent', ['ownerId', 'parentId', 'sort'])
export class NoteCategory {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  @Column({ name: 'parent_id', type: 'int', nullable: true, comment: '父分类ID(空为根层)' }) parentId: number | null;
  @Column({ type: 'varchar', length: 128, comment: '分类名称' }) name: string;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/**
 * API token（给 AI 工具/脚本读写个人内容用）：只存 SHA-256 哈希，明文创建时只回一次。
 * scope 五类 notes/bookmarks/prompts/skills/todos × read/write 勾选，守卫层按 scope 放行，
 * 服务器/监控/终端/Docker/管理员等永远拒绝。
 */
@Entity({ name: 'api_tokens', comment: 'API令牌(个人内容读写)' })
@Index('UQ_api_tokens_hash', ['tokenHash'], { unique: true })
@Index(['ownerId'])
export class ApiToken {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  @Column({ type: 'varchar', length: 128, comment: '令牌名称' }) name: string;
  @Column({ name: 'token_hash', type: 'varchar', length: 64, select: false, comment: '令牌SHA-256哈希' }) tokenHash: string;
  @Column({ type: 'varchar', length: 255, default: 'notes:read,notes:write', comment: '权限范围(逗号分隔)' }) scopes: string;
  @Column({ name: 'expires_at', type: 'datetime', precision: 6, nullable: true, comment: '过期时间(空为不过期)' }) expiresAt: Date | null;
  @Column({ name: 'last_used_at', type: 'datetime', precision: 6, nullable: true, comment: '最后使用时间' }) lastUsedAt: Date | null;
  @Column({ name: 'revoked_at', type: 'datetime', precision: 6, nullable: true, comment: '吊销时间(非空即失效)' }) revokedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
}

export type TodoPriority = 'low' | 'normal' | 'high';
@Entity({ name: 'todos', comment: '待办事项' })
@Index(['visibility', 'sort'])
@Index(['ownerId', 'sort'])
export class Todo extends OwnedContent {
  @Column({ type: 'varchar', length: 255, comment: '待办标题' }) title: string;
  @Column({ type: 'text', nullable: true, comment: '待办描述' }) description: string | null;
  @Column({ type: 'tinyint', width: 1, default: 0, comment: '是否完成(1是/0否)' }) done: boolean;
  @Column({ name: 'due_at', type: 'datetime', precision: 6, nullable: true, comment: '截止时间' }) dueAt: Date | null;
  /** 到期提醒提前量（分钟）：空=不提醒，0=到期时，10/60/1440=提前 10 分钟/1 小时/1 天 */
  @Column({ name: 'remind_before_min', type: 'int', nullable: true, comment: '到期提醒提前分钟数(空不提醒/0到期时)' }) remindBeforeMin: number | null;
  /** 本轮提醒已发送时间（防重复发；改截止时间/提前量时清空重算） */
  @Column({ name: 'reminded_at', type: 'datetime', precision: 6, nullable: true, comment: '到期提醒已发送时间' }) remindedAt: Date | null;
  @Column({ type: 'varchar', length: 16, default: 'normal', comment: '优先级(low/normal/high)' }) priority: TodoPriority;
}

export type ServerConnType = 'agent' | 'ssh' | 'docker_tcp_tls' | 'docker_socket';
export type ServerAuthType = 'password' | 'key' | 'none';
export type ServerStatus = 'online' | 'offline' | 'unknown';

/**
 * 被管服务器：私有资产，无公共概念，管理员也无特权（仅 owner 本人可见可改）。
 * 凭据列 select:false 且 service 序列化时剥离——接口永不回传明文/密文，只回 hasSecret 等布尔。
 */
@Entity({ name: 'servers', comment: '被管服务器' })
@Index('idx_servers_owner_sort', ['ownerId', 'sortOrder'])
@Index('idx_servers_agent_token', ['agentTokenHash'])
@Index(['ownerId'])
export class Server {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  @Column({ type: 'varchar', length: 128, comment: '服务器名称' }) name: string;
  @Column({ type: 'varchar', length: 255, comment: '主机地址' }) host: string;
  @Column({ type: 'int', default: 22, comment: '端口' }) port: number;
  @Column({ name: 'conn_type', type: 'varchar', length: 32, default: 'ssh', comment: '连接类型(agent反连/ssh/docker_tcp_tls/docker_socket)' }) connType: ServerConnType;
  @Column({ name: 'ssh_user', type: 'varchar', length: 128, nullable: true, comment: 'SSH用户名' }) sshUser: string | null;
  /** TCP+TLS 型可选 SSH 端口（扫描未部署栈/部署用）；ssh 型用 port */
  @Column({ name: 'ssh_port', type: 'int', default: 22, comment: 'SSH端口(TCP+TLS型可选SSH用)' }) sshPort: number;
  @Column({ name: 'auth_type', type: 'varchar', length: 16, default: 'password', comment: '认证方式(password/key/none)' }) authType: ServerAuthType;
  /** AES-256-GCM 密文（v1:iv:tag:ct），密码或私钥 */
  @Column({ name: 'secret_encrypted', type: 'text', nullable: true, select: false, comment: 'SSH密码或私钥密文(AES-256-GCM)' }) secretEncrypted: string | null;
  @Column({ name: 'docker_tls_ca_enc', type: 'text', nullable: true, select: false, comment: 'Docker TLS CA证书密文(AES-256-GCM)' }) dockerTlsCaEnc: string | null;
  @Column({ name: 'docker_tls_cert_enc', type: 'text', nullable: true, select: false, comment: 'Docker TLS客户端证书密文(AES-256-GCM)' }) dockerTlsCertEnc: string | null;
  @Column({ name: 'docker_tls_key_enc', type: 'text', nullable: true, select: false, comment: 'Docker TLS客户端私钥密文(AES-256-GCM)' }) dockerTlsKeyEnc: string | null;
  /** 监控 agent 上报鉴权，只存 SHA-256 哈希 */
  @Column({ name: 'agent_token_hash', type: 'varchar', length: 64, nullable: true, select: false, comment: '监控Agent令牌SHA-256哈希' }) agentTokenHash: string | null;
  /** Compose 目录扫描根（逗号/换行分隔的绝对路径），空 = 默认 /opt/stacks */
  @Column({ name: 'compose_dirs', type: 'text', nullable: true, comment: 'Compose目录扫描根(逗号/换行分隔,空为默认)' }) composeDirs: string | null;
  /**
   * 混合连接（现网 ssh 型带 docker_host）：conn_type=ssh 管监控/终端/Compose，
   * docker_host 非空时 Docker 走 TCP+TLS（docker_port），两者可同时存在。
   * 纯 docker_tcp_tls 型 host/port 即 Docker 端点，docker_host 可空（回落 host/port）。
   * docker_host 允许 tcp://host:port 旧写法，传输层解析。
   */
  @Column({ name: 'docker_host', type: 'varchar', length: 255, nullable: true, comment: 'Docker TCP+TLS主机(混合连接)' }) dockerHost: string | null;
  @Column({ name: 'docker_port', type: 'int', default: 2376, comment: 'Docker TCP+TLS端口' }) dockerPort: number;
  /** 现网 enable_docker/enable_monitor：关了的服务器迁过来不默认全开（服务端强制） */
  @Column({ name: 'enable_docker', type: 'tinyint', width: 1, default: 1, comment: '是否启用Docker管理(1是/0否)' }) enableDocker: boolean;
  @Column({ name: 'enable_monitor', type: 'tinyint', width: 1, default: 1, comment: '是否启用监控(1是/0否)' }) enableMonitor: boolean;
  /**
   * Agent 能力分级（2026-12-24 反连）：默认只监控（enable_monitor），
   * docker_read / docker_write / terminal 三个独立开关默认全关，逐档单独授权。
   * 服务端逐命令校验对应开关（查库最新值）+ 全局 OPS_WRITE/TERMINAL 开关，
   * 关时拒绝下发并审计；agent 侧另有方法/路径/目录白名单双保险。
   */
  @Column({ name: 'agent_docker_read', type: 'tinyint', width: 1, default: 0, comment: 'Agent只读Docker能力(1开/0关,默认关)' }) agentDockerRead: boolean;
  @Column({ name: 'agent_docker_write', type: 'tinyint', width: 1, default: 0, comment: 'Agent写Docker能力(启停/Compose编辑部署,1开/0关,默认关)' }) agentDockerWrite: boolean;
  @Column({ name: 'agent_terminal', type: 'tinyint', width: 1, default: 0, comment: 'Agent终端能力(容器/宿主shell,1开/0关,默认关)' }) agentTerminal: boolean;
  /** Agent hello 上报的自述信息（版本/主机名/OS/架构/Docker 可用性），仅展示，不作鉴权依据 */
  @Column({ name: 'agent_version', type: 'varchar', length: 32, nullable: true, comment: 'Agent版本(hello上报)' }) agentVersion: string | null;
  @Column({ name: 'agent_hostname', type: 'varchar', length: 128, nullable: true, comment: 'Agent主机名(hello上报)' }) agentHostname: string | null;
  @Column({ name: 'agent_os', type: 'varchar', length: 64, nullable: true, comment: 'Agent操作系统(hello上报)' }) agentOs: string | null;
  @Column({ name: 'agent_arch', type: 'varchar', length: 32, nullable: true, comment: 'Agent架构(hello上报)' }) agentArch: string | null;
  @Column({ name: 'agent_docker_available', type: 'tinyint', width: 1, default: 0, comment: 'Agent侧Docker是否可用(1是/0否)' }) agentDockerAvailable: boolean;
  @Column({ name: 'agent_connected_at', type: 'datetime', precision: 6, nullable: true, comment: 'Agent最近连接时间' }) agentConnectedAt: Date | null;
  /** 现网 hn_servers.sort_order */
  @Column({ name: 'sort_order', type: 'int', default: 0, comment: '排序值(升序)' }) sortOrder: number;
  /** SSH 主机公钥 SHA256 指纹（base64，可带 SHA256: 前缀）；填了则校验，不符拒绝连接 */
  @Column({ name: 'ssh_host_key', type: 'varchar', length: 128, nullable: true, comment: 'SSH主机公钥SHA256指纹' }) sshHostKey: string | null;
  /** 逗号分隔标签（哪吒对照：分组/筛选），空 = 无标签 */
  @Column({ type: 'varchar', length: 255, nullable: true, comment: '标签(逗号分隔)' }) tags: string | null;
  @Column({ type: 'varchar', length: 16, default: 'unknown', comment: '状态(online在线/offline离线/unknown未知)' }) status: ServerStatus;
  @Column({ name: 'last_seen_at', type: 'datetime', precision: 6, nullable: true, comment: '最近上报/在线时间' }) lastSeenAt: Date | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
