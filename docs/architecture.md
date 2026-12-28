# 架构

一个应用容器：React 前端静态文件、上传图片（`/uploads`）、NestJS API（`/api`）同进程同端口（`2027`），终端与 Agent 反连 WebSocket 同进程透传。

默认零配置：SQLite（数据卷 `/data/geeknav.db`）+ 内置 Redis；可选外部 MySQL（`DB_TYPE=mysql`）与外部 Redis（`REDIS_URL`），见[部署文档](deployment.md)。

```
浏览器 ──HTTPS──> [GeekNav 容器 :2027]
                    ├─ 前端静态（apps/web-react 构建产物）
                    ├─ /api  NestJS（apps/api）
                    ├─ /uploads  图片文件（volume，DB 只存链接）
                    └─ Agent 反连 WebSocket
SQLite（默认）/ MySQL（可选）──┘   内置 Redis / 外部 Redis（可选）──┘
被管服务器 ──Agent 反连 / SSH──> GeekNav
```

## 目录

| 路径 | 说明 |
|---|---|
| `apps/web-react` | React + TypeScript + Vite + Tailwind；shadcn/ui 基座、Animate UI 动效、Cult UI 特色组件三层 UI |
| `apps/api` | NestJS + TypeORM（SQLite 默认 / MySQL 可选）+ Redis |
| `apps/api/agent` | Python 3 标准库单文件 Agent（零依赖） |
| `apps/api/agent-go` | Go 静态二进制 Agent（amd64/arm64/arm） |
| `packages/shared` | 前后端共享类型 |
| `docs/assets` | README 预览截图 |

## 后端模块（`apps/api/src`）

- `auth`：本地登录（邮箱密码 / 邮箱验证码 / Google / GitHub / Passkey）或 OIDC 单点登录（四项参数齐全才启用）；OAuth 出站可走 `OAUTH_PROXY_URL`
- `nav`：分组/文件夹/链接、公共与私有隔离、状态探测、图标处理
- `content`：提示词 / Skill / 知识库 / 待办
- `servers`：Agent 反连（默认）/ SSH 接入、能力分级、凭据加密存储
- `ops`：Docker 容器/Compose 管理、终端、审计、监控采集与保留
- `nezha`：服务器/服务监控、告警、公开状态页
- `personal` / `users`：站点配置、天气/一言、头像、功能开关
- `database`：TypeORM 实体、migration（唯一改表方式）、种子数据

## 数据与权限

- 公共资源访客可见，登录用户只能隐藏；私有资源按用户隔离，非管理员不能建公共内容或提权
- 服务器凭据 AES-256-GCM 加密（`MASTER_KEY`），永不回显；Agent token 只存哈希
- 监控数据分层保留：原始 7 天 → 5 分钟聚合 30 天 → 1 小时聚合 365 天（可调）
- 图片落磁盘（`UPLOAD_DIR`），数据库只存 `/uploads/...` 链接

旧版 `hn-agent` 下载路径、旧 localStorage key、旧备份格式保留兼容读取；新安装一律 `geeknav-agent`。
