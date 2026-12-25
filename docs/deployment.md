# 部署

## 前置

- Docker + Docker Compose
- 外部 MySQL 5.7+：为 GeekNav 建独立库与专用账号（只授该库）
- 外部 Redis：独立 db index + key 前缀隔离

```sql
CREATE DATABASE geeknav CHARACTER SET utf8mb4;
CREATE USER 'geeknav'@'%' IDENTIFIED BY '<强密码>';
GRANT ALL PRIVILEGES ON geeknav.* TO 'geeknav'@'%';
```

## 启动

```bash
cp .env.example .env
# 必填：DB_* / REDIS_* / MASTER_KEY（openssl rand -base64 32）
# 按需：AGENT_PUBLIC_URL、邮箱验证码、Google/GitHub 登录
chmod 600 .env
docker compose up -d --build
curl http://127.0.0.1:3002/api/health
```

- 对外端口由 `APP_PORT` 控制（默认 3002，容器内固定 3014）。
- 上传图片在 `./uploads`（bind 目录），备份时与数据库一起备份；`MASTER_KEY` 与备份分开保存。
- 数据库表结构由 TypeORM migration 自动执行（`DB_MIGRATIONS_RUN=true`）；生产禁用 `DB_SYNCHRONIZE`。

## 反代与域名

- 面板域名可走 CDN/反代；HTTPS 时设 `COOKIE_SECURE=true`、`TRUST_PROXY=1`、`CORS_ORIGINS=https://你的域名`。
- **Agent 反连地址 `AGENT_PUBLIC_URL` 必须直连**（长连接经 CDN 会被掐），形如 `ws://agent.example.com:13002`；公网建议 `wss://` + 正规 TLS 证书。不要填内网 IP（服务端会拒绝下发给普通用户）；内网专用地址用 `AGENT_LAN_URL`，仅管理员可见。

## 登录方式（按需开启，缺配置自动禁用）

| 方式 | 配置 |
|---|---|
| 邮箱验证码 | `EMAIL_CODE_SECRET` + SMTP（`SMTP_*`，优先）或 Resend（`RESEND_API_KEY`），`MAIL_FROM` |
| Google | `GOOGLE_CLIENT_ID/SECRET/CALLBACK_URL`（回调 `https://你的域名/api/auth/google/callback`） |
| GitHub | `GITHUB_CLIENT_ID/SECRET/CALLBACK_URL`（回调 `https://你的域名/api/auth/github/callback`） |
| Passkey | 默认从请求域名推导 RP/Origin，一般不用填；与域名绑定，换域名需重新绑定 |
| OAuth 出站代理 | 直连 Google/GitHub 不通时填 `OAUTH_PROXY_URL` |

首次登录自动建号，无需注册；首个用户为管理员。用户名自动生成、可改、全局唯一。

## Docker 管理门控（默认全关）

- `OPS_WRITE_ENABLED`：容器/Compose 写操作（仍需页面确认 + 审计）。
- `OPS_TERMINAL_ENABLED`：容器终端。
- `OPS_ALLOW_LOCAL_SOCKET`：管理部署机本机 Docker（compose 已只读挂载 docker.sock 与 `/opt/stacks`）。
- 被管服务器在个人中心添加：Agent 反连一条命令安装（Python 版或 Go 静态二进制、宿主或容器版），或 SSH 接入；能力分级授权，监控默认开、Docker 读/写/终端默认关。

## 升级与回滚

```bash
git pull && docker compose up -d --build
```

升级前备份数据库与 `uploads/`。migration 只向前执行，回滚镜像前确认表结构兼容。
