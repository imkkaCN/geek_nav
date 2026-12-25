import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 索引优化 + 全表/全字段中文注释（2026-12-24，接 MonitorRetention 1735900000000 之后）。
 *
 * 查询模式盘点（repository find/where/order、maximum、delete、raw SQL 全量 grep）与索引结论：
 * - users：email/username/google_sub 等值查已有唯一索引；列表 order id 走主键。无新增。
 * - groups/prompts/skills/notes/todos：列表 (visibility='public' OR owner_id=?) order sort,id
 *   + maximum(sort) 已有 (visibility,sort)/(owner_id,sort)（InnoDB 二级索引尾部带主键 id，
 *   sort,id 排序可走索引）。notes 置顶/todos 未完成是取回后内存重排、content 搜索 q 是内存
 *   includes（正文 mediumtext），加索引也用不上，不建死索引（见 README 慢查询检查）。
 * - items/folders：group_id IN (...) order sort,id 已有 (group_id,sort)；folder_items
 *   folder_id IN order sort,id 已有 (folder_id,sort)，但 delete {itemId, folderId IN} 与按
 *   item 查只有 FK 单列索引 -> 新增 (item_id, folder_id)。
 * - user_hidden_public：唯一键 (user_id,target_type,target_id) 覆盖隐藏判定/按类型查；
 *   列表 where user_id order id 由既有 (user_id) 索引（物理为 user_id,id）覆盖。无新增。
 * - servers：列表 where owner_id order sort_order,id 只有单列 (owner_id) -> 新增
 *   (owner_id, sort_order)；agent 上报按 agent_token_hash 等值查（高频）此前无索引全表扫
 *   -> 新增 (agent_token_hash)。nezha/retention 的 find() 全表是小表全量语义，不建索引。
 * - user_features 唯一键 (user_id,feature_key) 覆盖按用户查；user_avatars/user_prefs/
 *   user_wallpapers/alert_configs/monitor_retention_configs/server_status 均主键等值查。无新增。
 * - monitor_metrics (server_id,ts) 覆盖范围查/排序/保留清理 LessThan/count；
 *   monitor_metrics_5m/1h 唯一键 (server_id,bucket_ts) 同理。无新增（不重复建）。
 * - compose_stacks 唯一键 (server_id,dir_hash) 覆盖发现 upsert 查；按 id+server_id 走主键。无新增。
 * - audit_logs：列表 where user_id order id DESC take<=200，既有 (user_id,created_at)
 *   排不出 id 序 -> 新增 (user_id, id)；(action,created_at) 保留（审计按动作查的预留）。
 * - user_pins (user_id,sort) 覆盖排序；user_clicks (user_id,clicks) 反向扫描覆盖
 *   clicks DESC（id 升序仅同分 tie-break，小表 filesort 可接受）；user_recent 列表
 *   order at_ms DESC, updated_at DESC, id DESC，既有 (user_id,at_ms) 缺 updated_at
 *   -> 新增 (user_id, at_ms, updated_at)。
 * - service_monitors：按用户列表由 (user_id) 覆盖；定时 tick where enabled=1 后按
 *   last_checked_at 判到期 -> 新增 (enabled, last_checked_at)。
 * - notify_channels：告警发送 where user_id AND enabled=1 再按 scope 过滤
 *   -> 新增 (user_id, enabled, scope)。
 * - cron_tasks/ddns_records：功能已移除、无查询，既有 (user_id)/(server_id) 保留，不新增。
 * - site_meta 主键 k 等值/排序查。无新增。
 * 既有冗余前缀索引（idx_hidden_user、idx_servers_owner、idx_recent_user_at、
 * idx_compose_server 等）本次不删：多为外键依赖索引、表规模小，删索引收益低而
 * 回滚/外键风险高，留待后续单独清理。
 *
 * 注释：31 张表 + 323 个字段全部中文注释（含保留策略三表，与其建表注释一致，
 * 保证 synchronize 建表环境也补齐）。COLUMN_DEFS 逐列写死完整定义（类型/长度/
 * 可空/默认/AUTO_INCREMENT/CURRENT_TIMESTAMP(6)/ON UPDATE），与实体元数据及
 * 历次迁移最终形态逐列核对（test/index-comments.spec.ts 用 TypeORM 元数据断言
 * 类型/可空/默认/注释与实体一致，防改错）。每表一条 ALTER 合并 ADD INDEX +
 * 全部 MODIFY COLUMN + 表 COMMENT，只重建一次；字符集不写死，沿用表默认
 * utf8mb4（历次建表均为 DEFAULT CHARSET=utf8mb4，列字符集不变）。
 * 幂等：ADD INDEX 前查 information_schema.STATISTICS，已有同名或同列序索引
 * （含 synchronize 自动命名的等价索引）则跳过；同名但列序不同直接抛错防漂移。
 * MODIFY 注释可重复执行。down：删本次新增索引 + 清注释（保留策略三表注释为
 * 上一迁移所建，down 不清）。
 *
 * EXPLAIN 验证清单见 README-staging「索引与注释」一节（本地无 MySQL 未实跑，
 * 部署后按清单在 staging 核对 key 列）。
 */

/** 新增索引：[表, 索引名, 列序]（实体侧 @Index 同名同步）。 */
export const NEW_INDEXES: Array<[string, string, string[]]> = [
  ['servers', 'idx_servers_owner_sort', ['owner_id', 'sort_order']],
  ['servers', 'idx_servers_agent_token', ['agent_token_hash']],
  ['folder_items', 'idx_fi_item_folder', ['item_id', 'folder_id']],
  ['audit_logs', 'idx_audit_user_id', ['user_id', 'id']],
  ['user_recent', 'idx_recent_user_at_updated', ['user_id', 'at_ms', 'updated_at']],
  ['service_monitors', 'idx_service_monitors_enabled_checked', ['enabled', 'last_checked_at']],
  ['notify_channels', 'idx_notify_channels_user_enabled_scope', ['user_id', 'enabled', 'scope']],
];

/** 全部表中文注释。 */
export const TABLE_COMMENTS: Record<string, string> = {
  users: '用户账号',
  groups: '导航分组',
  items: '导航链接',
  folders: '导航文件夹',
  folder_items: '文件夹内链接关系',
  user_hidden_public: '用户隐藏的公共内容',
  prompts: '提示词',
  skills: '技能',
  notes: '笔记',
  todos: '待办事项',
  servers: '被管服务器',
  user_features: '用户功能开关',
  user_avatars: '用户头像文件元数据',
  monitor_metrics: '监控原始指标',
  server_status: '服务器状态摘要',
  compose_stacks: 'Compose项目发现缓存',
  audit_logs: '写操作审计日志',
  monitor_metrics_5m: '监控5分钟聚合指标',
  monitor_metrics_1h: '监控1小时聚合指标',
  monitor_retention_configs: '监控数据保留期配置(每用户一份)',
  user_prefs: '用户个人偏好',
  user_pins: '用户置顶链接',
  user_recent: '用户最近使用链接',
  user_clicks: '用户链接点击计数',
  site_meta: '站点级键值配置',
  user_wallpapers: '用户自定义壁纸文件元数据',
  service_monitors: '服务可用性监控',
  notify_channels: '告警通知渠道',
  alert_configs: '告警阈值配置',
  cron_tasks: '定时任务(功能已移除,保留数据)',
  ddns_records: 'DDNS记录(功能已移除,保留数据)',
};

/** 全部字段：表 -> [列名, 完整列定义（不含 COMMENT）, 中文注释]。 */
export const COLUMN_DEFS: Record<string, Array<[string, string, string]>> = {
  users: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['username', 'VARCHAR(64) NULL', '用户名(唯一,可空)'],
    ['email', 'VARCHAR(191) NULL', '邮箱(唯一,可空)'],
    ['password_hash', 'VARCHAR(255) NULL', '密码哈希'],
    ['password_algo', 'VARCHAR(16) NOT NULL DEFAULT \'bcrypt\'', '密码算法(bcrypt/scrypt)'],
    ['nickname', 'VARCHAR(64) NOT NULL DEFAULT \'\'', '昵称'],
    ['avatar_url', 'VARCHAR(512) NULL', '头像链接'],
    ['bio', 'VARCHAR(255) NULL', '个人简介'],
    ['role', 'VARCHAR(16) NOT NULL DEFAULT \'user\'', '角色(admin管理员/user普通用户)'],
    ['google_sub', 'VARCHAR(128) NULL', 'Google账号唯一标识'],
    ['last_login_at', 'DATETIME(6) NULL', '最近登录时间'],
    ['sort_order', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  groups: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['name', 'VARCHAR(128) NOT NULL', '分组名称'],
    ['icon', 'VARCHAR(512) NULL', '分组图标'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  items: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['group_id', 'INT NOT NULL', '所属分组ID'],
    ['title', 'VARCHAR(255) NOT NULL', '链接标题'],
    ['url', 'VARCHAR(2048) NOT NULL', '链接地址'],
    ['lan_url', 'VARCHAR(2048) NULL', '内网链接地址'],
    ['description', 'VARCHAR(512) NULL', '链接描述'],
    ['icon_url', 'VARCHAR(2000) NULL', '图标链接'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  folders: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['group_id', 'INT NOT NULL', '所属分组ID'],
    ['name', 'VARCHAR(128) NOT NULL', '文件夹名称'],
    ['icon', 'VARCHAR(512) NULL', '文件夹图标'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  folder_items: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['folder_id', 'INT NOT NULL', '文件夹ID'],
    ['item_id', 'INT NOT NULL', '导航链接ID'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
  ],
  user_hidden_public: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['target_type', 'VARCHAR(16) NOT NULL', '目标类型(group/item/folder/prompt/skill/note/todo)'],
    ['target_id', 'INT NOT NULL', '目标ID'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
  ],
  prompts: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['title', 'VARCHAR(255) NOT NULL', '提示词标题'],
    ['content', 'MEDIUMTEXT NOT NULL', '提示词正文'],
    ['category', 'VARCHAR(64) NULL', '分类'],
    ['tags', 'VARCHAR(255) NULL', '标签(逗号分隔)'],
  ],
  skills: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['name', 'VARCHAR(100) NULL', '技能标识名'],
    ['title', 'VARCHAR(255) NOT NULL', '技能标题'],
    ['content', 'MEDIUMTEXT NOT NULL', '技能正文(Markdown)'],
    ['description', 'VARCHAR(1000) NULL', '技能描述'],
    ['source_url', 'VARCHAR(2048) NULL', '来源链接'],
    ['version', 'VARCHAR(32) NULL', '版本号'],
    ['tags', 'VARCHAR(255) NULL', '标签(逗号分隔)'],
  ],
  notes: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['title', 'VARCHAR(255) NOT NULL', '笔记标题'],
    ['content', 'MEDIUMTEXT NOT NULL', '笔记正文'],
    ['pinned', 'TINYINT(1) NOT NULL DEFAULT 0', '是否置顶(1是/0否)'],
    ['remind_at', 'DATETIME(6) NULL', '提醒时间'],
  ],
  todos: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['visibility', 'VARCHAR(16) NOT NULL DEFAULT \'private\'', '可见性(public公共/private私有)'],
    ['owner_id', 'INT NULL', '所有者用户ID(公共内容为空)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['title', 'VARCHAR(255) NOT NULL', '待办标题'],
    ['description', 'TEXT NULL', '待办描述'],
    ['done', 'TINYINT(1) NOT NULL DEFAULT 0', '是否完成(1是/0否)'],
    ['due_at', 'DATETIME(6) NULL', '截止时间'],
    ['priority', 'VARCHAR(16) NOT NULL DEFAULT \'normal\'', '优先级(low/normal/high)'],
  ],
  servers: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['owner_id', 'INT NOT NULL', '所有者用户ID'],
    ['name', 'VARCHAR(128) NOT NULL', '服务器名称'],
    ['host', 'VARCHAR(255) NOT NULL', '主机地址'],
    ['port', 'INT NOT NULL DEFAULT 22', '端口'],
    ['conn_type', 'VARCHAR(32) NOT NULL DEFAULT \'ssh\'', '连接类型(ssh/docker_tcp_tls/docker_socket)'],
    ['ssh_user', 'VARCHAR(128) NULL', 'SSH用户名'],
    ['ssh_port', 'INT NOT NULL DEFAULT 22', 'SSH端口(TCP+TLS型可选SSH用)'],
    ['auth_type', 'VARCHAR(16) NOT NULL DEFAULT \'password\'', '认证方式(password/key/none)'],
    ['secret_encrypted', 'TEXT NULL', 'SSH密码或私钥密文(AES-256-GCM)'],
    ['docker_tls_ca_enc', 'TEXT NULL', 'Docker TLS CA证书密文(AES-256-GCM)'],
    ['docker_tls_cert_enc', 'TEXT NULL', 'Docker TLS客户端证书密文(AES-256-GCM)'],
    ['docker_tls_key_enc', 'TEXT NULL', 'Docker TLS客户端私钥密文(AES-256-GCM)'],
    ['agent_token_hash', 'VARCHAR(64) NULL', '监控Agent令牌SHA-256哈希'],
    ['compose_dirs', 'TEXT NULL', 'Compose目录扫描根(逗号/换行分隔,空为默认)'],
    ['docker_host', 'VARCHAR(255) NULL', 'Docker TCP+TLS主机(混合连接)'],
    ['docker_port', 'INT NOT NULL DEFAULT 2376', 'Docker TCP+TLS端口'],
    ['enable_docker', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用Docker管理(1是/0否)'],
    ['enable_monitor', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用监控(1是/0否)'],
    ['sort_order', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
    ['ssh_host_key', 'VARCHAR(128) NULL', 'SSH主机公钥SHA256指纹'],
    ['tags', 'VARCHAR(255) NULL', '标签(逗号分隔)'],
    ['status', 'VARCHAR(16) NOT NULL DEFAULT \'unknown\'', '状态(online在线/offline离线/unknown未知)'],
    ['last_seen_at', 'DATETIME(6) NULL', '最近上报/在线时间'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  user_features: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['feature_key', 'VARCHAR(32) NOT NULL', '功能键(docker/monitor/prompts/skills/notes/todos/terminal)'],
    ['enabled', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用(1启用/0停用)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  user_avatars: [
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['mime', 'VARCHAR(32) NOT NULL', '文件MIME类型'],
    ['size', 'INT NOT NULL', '文件大小(字节)'],
    ['width', 'INT NULL', '图片宽度(像素)'],
    ['height', 'INT NULL', '图片高度(像素)'],
    ['file_path', 'VARCHAR(512) NOT NULL', '头像文件存储相对路径'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  monitor_metrics: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['server_id', 'INT NOT NULL', '服务器ID'],
    ['ts', 'DATETIME(6) NOT NULL', '指标采集时间'],
    ['source', 'VARCHAR(16) NOT NULL DEFAULT \'agent\'', '采集来源(agent上报/ssh采集)'],
    ['cpu_pct', 'DOUBLE NULL', 'CPU使用率(%)'],
    ['mem_used_mb', 'INT NULL', '内存已用(MB)'],
    ['mem_total_mb', 'INT NULL', '内存总量(MB)'],
    ['disk_used_mb', 'INT NULL', '磁盘已用(MB)'],
    ['disk_total_mb', 'INT NULL', '磁盘总量(MB)'],
    ['load1', 'DOUBLE NULL', '1分钟负载'],
    ['load5', 'DOUBLE NULL', '5分钟负载'],
    ['load15', 'DOUBLE NULL', '15分钟负载'],
    ['net_rx_bytes', 'BIGINT NULL', '累计接收字节(计数器)'],
    ['net_tx_bytes', 'BIGINT NULL', '累计发送字节(计数器)'],
    ['uptime_sec', 'INT NULL', '开机时长(秒)'],
    ['extra', 'TEXT NULL', '附加指标JSON字符串'],
  ],
  server_status: [
    ['server_id', 'INT NOT NULL', '服务器ID'],
    ['status', 'VARCHAR(16) NOT NULL DEFAULT \'unknown\'', '状态(online在线/offline离线/unknown未知)'],
    ['cpu_pct', 'DOUBLE NULL', 'CPU使用率(%)'],
    ['mem_pct', 'DOUBLE NULL', '内存使用率(%)'],
    ['disk_pct', 'DOUBLE NULL', '磁盘使用率(%)'],
    ['load1', 'DOUBLE NULL', '1分钟负载'],
    ['uptime_sec', 'INT NULL', '开机时长(秒)'],
    ['container_running', 'INT NULL', '运行中容器数'],
    ['container_total', 'INT NULL', '容器总数'],
    ['last_error', 'VARCHAR(255) NULL', '最近错误简述(脱敏)'],
    ['last_seen_at', 'DATETIME(6) NULL', '最近上报/在线时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  compose_stacks: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['server_id', 'INT NOT NULL', '服务器ID'],
    ['name', 'VARCHAR(128) NOT NULL', 'Compose项目名'],
    ['working_dir', 'VARCHAR(512) NOT NULL', 'Compose项目工作目录'],
    ['dir_hash', 'VARCHAR(64) NOT NULL', '工作目录SHA-256哈希(唯一键用)'],
    ['config_files', 'TEXT NULL', 'Compose文件路径(逗号分隔)'],
    ['source', 'VARCHAR(16) NOT NULL DEFAULT \'labels\'', '发现来源(labels/scan/both)'],
    ['services', 'TEXT NULL', '服务名JSON数组字符串'],
    ['discovered_at', 'DATETIME(6) NOT NULL', '最近发现时间'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  audit_logs: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NULL', '用户ID'],
    ['action', 'VARCHAR(64) NOT NULL', '操作动作'],
    ['target_type', 'VARCHAR(32) NOT NULL', '操作目标类型'],
    ['target_id', 'VARCHAR(128) NULL', '操作目标ID'],
    ['server_id', 'INT NULL', '服务器ID'],
    ['result', 'VARCHAR(16) NOT NULL', '操作结果(ok/denied/error/disabled)'],
    ['detail', 'VARCHAR(512) NULL', '详情(脱敏)'],
    ['ip', 'VARCHAR(64) NULL', '操作来源IP'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
  ],
  monitor_metrics_5m: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['server_id', 'INT NOT NULL', '服务器ID'],
    ['bucket_ts', 'DATETIME(6) NOT NULL', '聚合桶起始时间'],
    ['samples', 'INT NOT NULL DEFAULT 0', '桶内样本数'],
    ['cpu_pct_avg', 'DOUBLE NULL', 'CPU使用率平均值(%)'],
    ['mem_used_mb_avg', 'DOUBLE NULL', '内存已用平均值(MB)'],
    ['mem_total_mb_avg', 'DOUBLE NULL', '内存总量平均值(MB)'],
    ['disk_used_mb_avg', 'DOUBLE NULL', '磁盘已用平均值(MB)'],
    ['disk_total_mb_avg', 'DOUBLE NULL', '磁盘总量平均值(MB)'],
    ['load1_avg', 'DOUBLE NULL', '1分钟负载平均值'],
    ['load5_avg', 'DOUBLE NULL', '5分钟负载平均值'],
    ['load15_avg', 'DOUBLE NULL', '15分钟负载平均值'],
    ['net_rx_bytes_max', 'BIGINT NULL', '累计接收字节最大值(计数器)'],
    ['net_tx_bytes_max', 'BIGINT NULL', '累计发送字节最大值(计数器)'],
    ['net_rx_bps_avg', 'DOUBLE NULL', '接收速率平均值(B/s)'],
    ['net_tx_bps_avg', 'DOUBLE NULL', '发送速率平均值(B/s)'],
  ],
  monitor_metrics_1h: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['server_id', 'INT NOT NULL', '服务器ID'],
    ['bucket_ts', 'DATETIME(6) NOT NULL', '聚合桶起始时间'],
    ['samples', 'INT NOT NULL DEFAULT 0', '桶内样本数'],
    ['cpu_pct_avg', 'DOUBLE NULL', 'CPU使用率平均值(%)'],
    ['mem_used_mb_avg', 'DOUBLE NULL', '内存已用平均值(MB)'],
    ['mem_total_mb_avg', 'DOUBLE NULL', '内存总量平均值(MB)'],
    ['disk_used_mb_avg', 'DOUBLE NULL', '磁盘已用平均值(MB)'],
    ['disk_total_mb_avg', 'DOUBLE NULL', '磁盘总量平均值(MB)'],
    ['load1_avg', 'DOUBLE NULL', '1分钟负载平均值'],
    ['load5_avg', 'DOUBLE NULL', '5分钟负载平均值'],
    ['load15_avg', 'DOUBLE NULL', '15分钟负载平均值'],
    ['net_rx_bytes_max', 'BIGINT NULL', '累计接收字节最大值(计数器)'],
    ['net_tx_bytes_max', 'BIGINT NULL', '累计发送字节最大值(计数器)'],
    ['net_rx_bps_avg', 'DOUBLE NULL', '接收速率平均值(B/s)'],
    ['net_tx_bps_avg', 'DOUBLE NULL', '发送速率平均值(B/s)'],
  ],
  monitor_retention_configs: [
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['raw_days', 'INT NOT NULL DEFAULT 7', '原始指标保留天数'],
    ['m5_days', 'INT NOT NULL DEFAULT 30', '5分钟聚合保留天数'],
    ['h1_days', 'INT NOT NULL DEFAULT 365', '1小时聚合保留天数'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  user_prefs: [
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['wallpaper', 'VARCHAR(20) NOT NULL DEFAULT \'aurora\'', '壁纸类型(none/aurora/grid/sunset/ocean/custom)'],
    ['wallpaper_url', 'VARCHAR(2048) NULL', '自定义壁纸链接'],
    ['layout', 'VARCHAR(20) NOT NULL DEFAULT \'cozy\'', '布局(cozy/compact/list)'],
    ['docker_view', 'VARCHAR(10) NOT NULL DEFAULT \'card\'', 'Docker视图(card/list)'],
    ['monitor_view', 'VARCHAR(10) NOT NULL DEFAULT \'card\'', '监控视图(card/list)'],
    ['show_clock_weather', 'TINYINT(1) NOT NULL DEFAULT 1', '是否显示时钟天气(1是/0否)'],
    ['weather_city', 'VARCHAR(60) NOT NULL DEFAULT \'\'', '天气城市'],
    ['weather_mode', 'VARCHAR(10) NOT NULL DEFAULT \'city\'', '天气定位方式(city/geo)'],
    ['weather_lat', 'DOUBLE NULL', '天气纬度'],
    ['weather_lon', 'DOUBLE NULL', '天气经度'],
    ['weather_place', 'VARCHAR(60) NOT NULL DEFAULT \'\'', '天气地点名'],
    ['theme', 'VARCHAR(16) NOT NULL DEFAULT \'dark\'', '主题(dark/light/system)'],
    ['link_mode', 'VARCHAR(8) NOT NULL DEFAULT \'lan\'', '链接模式(lan内网优先/wan外网)'],
    ['search_engine', 'VARCHAR(32) NOT NULL DEFAULT \'google\'', '搜索引擎'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  user_pins: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['item_id', 'INT NOT NULL', '导航链接ID'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
  ],
  user_recent: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['item_id', 'INT NOT NULL', '导航链接ID'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['at_ms', 'BIGINT NOT NULL DEFAULT 0', '最近使用时间(毫秒时间戳)'],
    ['sort', 'INT NOT NULL DEFAULT 0', '排序值(升序)'],
  ],
  user_clicks: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['item_id', 'INT NOT NULL', '导航链接ID'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
    ['clicks', 'INT NOT NULL DEFAULT 0', '点击次数'],
  ],
  site_meta: [
    ['k', 'VARCHAR(64) NOT NULL', '配置键'],
    ['v', 'VARCHAR(500) NOT NULL DEFAULT \'\'', '配置值'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  user_wallpapers: [
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['mime', 'VARCHAR(32) NOT NULL', '文件MIME类型'],
    ['size', 'INT NOT NULL', '文件大小(字节)'],
    ['width', 'INT NULL', '图片宽度(像素)'],
    ['height', 'INT NULL', '图片高度(像素)'],
    ['file_path', 'VARCHAR(512) NOT NULL', '壁纸文件存储相对路径'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  service_monitors: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['name', 'VARCHAR(128) NOT NULL', '监控名称'],
    ['type', 'VARCHAR(16) NOT NULL DEFAULT \'http\'', '监控类型(http/tcp/ping/ssl)'],
    ['target', 'VARCHAR(1024) NOT NULL', '监控目标(URL或主机)'],
    ['port', 'INT NULL', '监控端口'],
    ['interval_sec', 'INT NOT NULL DEFAULT 60', '检查间隔(秒)'],
    ['enabled', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用(1启用/0停用)'],
    ['last_status', 'VARCHAR(16) NOT NULL DEFAULT \'unknown\'', '最近状态(up正常/down不可用/unknown未知)'],
    ['last_latency_ms', 'INT NULL', '最近延迟(毫秒)'],
    ['last_message', 'VARCHAR(512) NULL', '最近检查信息'],
    ['last_checked_at', 'DATETIME(6) NULL', '最近检查时间'],
    ['ssl_expires_at', 'DATETIME(6) NULL', 'SSL证书到期时间'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  notify_channels: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['name', 'VARCHAR(128) NOT NULL', '渠道名称'],
    ['type', 'VARCHAR(16) NOT NULL DEFAULT \'webhook\'', '渠道类型(webhook/bark/telegram)'],
    ['url', 'TEXT NOT NULL', '渠道地址(webhook/bark基址/telegram chat_id)'],
    ['secret_enc', 'TEXT NULL', '渠道密钥密文(AES-256-GCM)'],
    ['scope', 'VARCHAR(16) NOT NULL DEFAULT \'both\'', '告警范围(server/service/both)'],
    ['enabled', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用(1启用/0停用)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  alert_configs: [
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['cpu_threshold', 'INT NOT NULL DEFAULT 90', 'CPU告警阈值(%)'],
    ['mem_threshold', 'INT NOT NULL DEFAULT 90', '内存告警阈值(%)'],
    ['disk_threshold', 'INT NOT NULL DEFAULT 90', '磁盘告警阈值(%)'],
    ['offline_alert', 'TINYINT(1) NOT NULL DEFAULT 1', '是否开启离线告警(1是/0否)'],
    ['service_down_alert', 'TINYINT(1) NOT NULL DEFAULT 1', '是否开启服务不可用告警(1是/0否)'],
    ['ssl_expiry_days', 'INT NOT NULL DEFAULT 7', 'SSL证书提前告警天数(0关闭)'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  cron_tasks: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['server_id', 'INT NOT NULL', '服务器ID'],
    ['name', 'VARCHAR(128) NOT NULL', '任务名称'],
    ['command', 'TEXT NOT NULL', '执行命令'],
    ['interval_minutes', 'INT NOT NULL DEFAULT 60', '执行间隔(分钟)'],
    ['enabled', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用(1启用/0停用)'],
    ['last_run_at', 'DATETIME(6) NULL', '最近执行时间'],
    ['last_status', 'VARCHAR(16) NOT NULL DEFAULT \'unknown\'', '最近执行状态(ok/error/unknown)'],
    ['last_output', 'TEXT NULL', '最近执行输出(截断)'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
  ddns_records: [
    ['id', 'INT NOT NULL AUTO_INCREMENT', '主键'],
    ['user_id', 'INT NOT NULL', '用户ID'],
    ['name', 'VARCHAR(128) NOT NULL', '记录名称'],
    ['domain', 'VARCHAR(255) NOT NULL', '域名'],
    ['url_template', 'TEXT NOT NULL', 'DDNS更新URL模板'],
    ['enabled', 'TINYINT(1) NOT NULL DEFAULT 1', '是否启用(1启用/0停用)'],
    ['last_ip', 'VARCHAR(64) NULL', '最近解析IP'],
    ['last_status', 'VARCHAR(16) NOT NULL DEFAULT \'unknown\'', '最近更新状态(ok/error/unknown)'],
    ['last_checked_at', 'DATETIME(6) NULL', '最近检查时间'],
    ['created_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)', '创建时间'],
    ['updated_at', 'DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)', '更新时间'],
  ],
};

/** 注释由上一迁移（MonitorRetention）建表时所带，down 不清这三表。 */
const RETENTION_TABLES = new Set(['monitor_metrics_5m', 'monitor_metrics_1h', 'monitor_retention_configs']);

const esc = (s: string) => s.replace(/'/g, "''");

export class IndexAndComments1736000000000 implements MigrationInterface {
  name = 'IndexAndComments1736000000000';

  /** 表上现有索引：索引名 -> 列序（information_schema.STATISTICS，5.7/8 通用）。 */
  private async existingIndexes(q: QueryRunner, table: string): Promise<Map<string, string[]>> {
    const rows = await q.query(
      `SELECT INDEX_NAME AS name, COLUMN_NAME AS col FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
       ORDER BY INDEX_NAME, SEQ_IN_INDEX`, [table]);
    const map = new Map<string, string[]>();
    for (const r of rows) {
      const cols = map.get(r.name) ?? [];
      cols.push(r.col);
      map.set(r.name, cols);
    }
    return map;
  }

  async up(q: QueryRunner): Promise<void> {
    for (const [table, tableComment] of Object.entries(TABLE_COMMENTS)) {
      const existing = await this.existingIndexes(q, table);
      const parts: string[] = [];
      for (const [t, indexName, cols] of NEW_INDEXES.filter(([t]) => t === table)) {
        const sameName = existing.get(indexName);
        if (sameName && sameName.join(',') !== cols.join(','))
          throw new Error(`${t}.${indexName} 已存在但列序为 (${sameName.join(',')})，与期望 (${cols.join(',')}) 不一致，停止迁移防漂移`);
        const equivalent = [...existing.values()].some((c) => c.join(',') === cols.join(','));
        if (!equivalent)
          parts.push(`ADD INDEX \`${indexName}\` (${cols.map((c) => `\`${c}\``).join(', ')})`);
      }
      for (const [col, def, comment] of COLUMN_DEFS[table])
        parts.push(`MODIFY COLUMN \`${col}\` ${def} COMMENT '${esc(comment)}'`);
      parts.push(`COMMENT='${esc(tableComment)}'`);
      await q.query(`ALTER TABLE \`${table}\` ${parts.join(', ')}`);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of Object.keys(TABLE_COMMENTS).reverse()) {
      const existing = await this.existingIndexes(q, table);
      const parts: string[] = [];
      for (const [t, indexName] of NEW_INDEXES.filter(([t]) => t === table))
        if (existing.has(indexName)) parts.push(`DROP INDEX \`${indexName}\``);
      if (!RETENTION_TABLES.has(table)) {
        for (const [col, def] of COLUMN_DEFS[table])
          parts.push(`MODIFY COLUMN \`${col}\` ${def} COMMENT ''`);
        parts.push(`COMMENT=''`);
      }
      if (parts.length) await q.query(`ALTER TABLE \`${table}\` ${parts.join(', ')}`);
    }
  }
}
