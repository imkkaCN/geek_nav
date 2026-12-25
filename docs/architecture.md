# 架构

GeekNav 是一个应用容器：React 前端静态文件、上传图片（`/uploads`）与 NestJS API（`/api`）同进程同端口，终端 WebSocket 同进程透传。MySQL 与 Redis 使用外部现有实例（独立库/账号、独立 Redis db index + key 前缀），不自带数据库容器。

```
浏览器 ──HTTPS──> [GeekNav 容器 :3014]
                    ├─ 前端静态（apps/web-react 构建产物）
                    ├─ /api  NestJS（apps/api）
                    ├─ /uploads  图片文件（volume，DB 只存链接）
                    └─ Agent 反连 WebSocket
外部 MySQL 5.7+ ──┘   外部 Redis ──┘
被管服务器 ──Agent 反连 / SSH──> GeekNav
```

## 目录

| 路径 | 说明 |
|---|---|
| `apps/web-react` | React 19 + TypeScript + Vite + Tailwind CSS 4；shadcn/ui 基座、Animate UI 动效、Cult UI 特色组件三层 UI |
| `apps/api` | NestJS 11 + TypeORM（MySQL）+ Redis；登录、导航、内容、Docker/监控、服务器接入 |
| `apps/api/agent` | Python 3 标准库单文件 Agent（`geeknav-agent.py`，零依赖） |
| `apps/api/agent-go` | Go 静态二进制 Agent（无 Python 机器用，amd64/arm64/arm） |
| `packages/shared` | 前后端共享类型 |
| `docs/assets` | README 预览截图 |

## 后端模块（`apps/api/src`）

- `auth`：邮箱验证码、Google、GitHub、Passkey 无感登录（未注册自动建号）；OAuth 出站可走 `OAUTH_PROXY_URL`。
- `nav`：分组/文件夹/链接、公共与私有隔离、状态探测、图标处理。
- `content`：提示词 / Skill / 备忘 / 待办。
- `servers`：服务器接入（Agent 反连默认、SSH 备选）、能力分级、凭据加密存储。
- `ops`：Docker 容器/Compose 管理、终端、审计、监控采集与保留策略。
- `nezha`：服务器/服务监控、告警通道与绑定（形态参考哪吒监控）。
- `personal` / `users`：站点配置、天气/一言、头像、功能开关。
- `database`：TypeORM 实体、migration（唯一改表方式）、种子数据。

## 数据与权限

- 公共资源：访客可见；登录用户只能隐藏，不能改删。私有资源按用户隔离；非管理员新建默认私有，不能创建公共内容或提权。
- 服务器凭据 AES-256-GCM 加密（`MASTER_KEY`），永不回显；Agent token 只存哈希。
- 监控数据分层保留：原始 7 天 → 5 分钟聚合 30 天 → 1 小时聚合 365 天（可调）。
- 图片落磁盘（`UPLOAD_DIR`），数据库只存 `/uploads/...` 链接。

## 兼容说明

旧版 `hn-agent` 下载路径、旧 localStorage key、旧备份格式保留兼容读取，已装 Agent 升级不断连；新安装一律使用 `geeknav-agent`。
