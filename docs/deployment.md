# 部署

English: [deployment.en.md](deployment.en.md)

前置：Docker + Docker Compose，一个空闲端口（默认 `2027`）。默认零配置：SQLite + 内置 Redis，无 `.env` 也能启动；管理员未配时自动生成（`admin@example.com` + 随机密码）并打印到日志。数据在 `geeknav-data` 卷 `/data`（数据库、上传图片、自动生成的密钥）。

## 方式一：一键安装脚本（推荐）

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

- 交互式只问管理员邮箱与密码，其余密钥自动生成写入 `.env`（权限 `600`）
- 非交互：`ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='change-me-please' APP_PORT=2027 sh install.sh`
- 默认装到 `./geeknav`（`INSTALL_DIR=/opt/geeknav` 可改）；重跑即升级，不丢数据与密钥
- 装完访问 <http://127.0.0.1:2027>

## 方式二：Docker Compose

```yaml
name: geeknav
services:
  app:
    image: ghcr.io/imkkacn/geek_nav:latest
    restart: unless-stopped
    env_file:
      - path: .env
        required: false
    environment:
      ADMIN_EMAIL: ${ADMIN_EMAIL:-}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD:-}
      REDIS_HOST: ${REDIS_HOST:-redis}
    ports: ["${APP_PORT:-2027}:2027"]
    volumes: [geeknav-data:/data]
    depends_on: [redis]
  redis:
    image: redis:7-alpine
    restart: unless-stopped
    volumes: [geeknav-redis:/data]
volumes:
  geeknav-data:
  geeknav-redis:
```

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
docker compose logs app | grep 默认管理员
```

## 方式三：docker run 单容器

镜像内嵌 Redis，无需另起容器：

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
docker logs geeknav | grep 默认管理员
```

## 配置参数

全部可选。写进可选 `.env`、compose 的 `environment:` 或 `docker run -e`。

### 基础与管理员

| 变量 | 默认 | 作用 |
|---|---|---|
| `APP_PORT` | `2027` | 宿主机访问端口（compose 映射到容器 `2027`）；`docker run` 用 `-p <APP_PORT>:2027` |
| `PORT` | `2027` | 容器内监听端口，一般不用改；改了要同步改 compose 映射右侧 |
| `TZ` | `Asia/Shanghai` | 时区 |
| `ADMIN_EMAIL` | 自动生成 `admin@example.com` | 管理员邮箱（邮箱格式）；空库首启创建管理员 |
| `ADMIN_PASSWORD` | 自动生成随机密码并打印日志 | 管理员密码，至少 8 位；只在首启生效，重启不覆盖已有密码。**上线后请立即改密码** |
| `DATA_DIR` | `/data` | 数据目录（SQLite 文件、上传图片、自动生成的密钥文件都在这里，挂数据卷持久化） |
| `UPLOAD_DIR` | `/data/uploads` | 上传图片目录 |
| `PUBLIC_DIR` | `/app/public` | 前端静态文件目录，一般不用改 |
| `SEED_MODE` | `prod` | 常用网站种子：`prod`/`staging` 空库首启种一次，`off` 永不种 |
| `INSTALL_DIR` | `./geeknav` | 仅 `install.sh`：安装目录 |
| `GEEKNAV_SKIP_PULL` | 无 | 仅 `install.sh`：设 `1` 跳过拉镜像，用本地已有镜像 |

### 数据库

| 变量 | 默认 | 作用 |
|---|---|---|
| `DB_TYPE` | `sqlite` | `sqlite` 零配置；`mysql` 时才需要下面 MySQL 参数。没写但配了 `DB_HOST` 时按 MySQL（兼容老配置） |
| `DB_PATH` | `/data/geeknav.db` | SQLite 文件路径（仅 sqlite） |
| `SQLITE_PATH` | 无 | `DB_PATH` 的别名，二选一 |
| `DB_HOST` | 无 | MySQL 主机（`DB_TYPE=mysql` 必填；内置 MySQL 片段填 `mysql`） |
| `DB_PORT` | `3306` | MySQL 端口 |
| `DB_USER` | 无 | MySQL 用户（mysql 必填） |
| `DB_PASSWORD` | 无 | MySQL 密码（mysql 必填） |
| `DB_NAME` | 无 | MySQL 库名（mysql 必填） |
| `DB_MIGRATIONS_RUN` | 无 | MySQL 时设 `true`，启动自动跑迁移建表 |
| `DB_SYNCHRONIZE` | `false` | TypeORM 自动同步表结构，生产禁用（仅临时 staging） |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | `false` | 外部 MySQL 8 用 `caching_sha2_password` 且非 TLS 时设 `true` |

### Redis

| 变量 | 默认 | 作用 |
|---|---|---|
| `REDIS_URL` | 无（内置 Redis） | 外部 Redis，如 `redis://:密码@host:6379/0`、`rediss://...`（TLS）；设了就不用内置 |
| `REDIS_HOST` | compose 内 `redis`，单容器 `127.0.0.1` | Redis 主机（不用 `REDIS_URL` 时） |
| `REDIS_PORT` | `6379` | Redis 端口 |
| `REDIS_DB` | `0` | Redis 数据库编号（多实例共用时隔离） |
| `REDIS_PASSWORD` | 无 | Redis 密码（不用 `REDIS_URL` 时） |
| `REDIS_PREFIX` | 无 | Redis key 前缀（多实例共用时隔离） |
| `REDIS_EMBEDDED` | `true` | 单容器内嵌 Redis 开关；设 `false` 不启动内嵌 |
| `DISABLE_REDIS` | `false` | 设 `true` 完全不用 Redis，降级内存（仅测试） |

### 密钥与安全

| 变量 | 默认 | 作用 |
|---|---|---|
| `MASTER_KEY` | 自动生成存 `/data/.master-key` | 服务器凭据加密主密钥，32 字节 base64（`openssl rand -base64 32`）；自己配了要保存好，换了已存凭据解不开 |
| `EMAIL_CODE_SECRET` | 自动生成存 `/data/.email-code-secret` | 邮箱验证码哈希密钥 |
| `COOKIE_SECURE` | `false` | HTTPS 反代/CDN 后设 `true`，登录 Cookie 只走 HTTPS |
| `TRUST_PROXY` | 无 | 经反代/CDN 时设 `1`（或 `true`），正确识别真实 IP |
| `CORS_ORIGINS` | 本地开发地址 | 允许的跨域来源，逗号分隔；同源部署不用改，HTTPS 域名部署设 `https://你的域名` |

### 登录与发信（可选，不配自动禁用）

| 变量 | 默认 | 作用 |
|---|---|---|
| `SMTP_HOST` | 无 | 邮箱验证码发信 SMTP 主机（优先于 Resend） |
| `SMTP_PORT` | `587` | SMTP 端口（587 STARTTLS / 465 隐式 TLS） |
| `SMTP_USER` | 无 | SMTP 用户名 |
| `SMTP_PASSWORD` | 无 | SMTP 密码 |
| `SMTP_SECURE` | 端口 465 时自动 `true` | 隐式 TLS 开关 |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | 自签证书 SMTP 设 `false` 跳过证书校验 |
| `RESEND_API_KEY` | 无 | Resend 发信 API Key（没配 SMTP 时用） |
| `MAIL_FROM` | 无 | 发件人，如 `GeekNav <noreply@example.com>`（SMTP/Resend 都需要） |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 无 | Google 登录 OAuth 凭据 |
| `GOOGLE_CALLBACK_URL` | 无 | Google 回调 `https://你的域名/api/auth/google/callback` |
| `GOOGLE_SUCCESS_REDIRECT` | `/` | Google 登录成功后跳转路径 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 无 | GitHub 登录 OAuth 凭据 |
| `GITHUB_CALLBACK_URL` | 无 | GitHub 回调 `https://你的域名/api/auth/github/callback` |
| `GITHUB_SUCCESS_REDIRECT` | `/` | GitHub 登录成功后跳转路径 |
| `OIDC_ISSUER` | 无 | OIDC 单点登录 issuer（如 Logto `https://auth.example.com/oidc`）；与下三项齐全才启用，默认关走本地登录 |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | 无 | OIDC 客户端凭据 |
| `OIDC_REDIRECT_URI` | 无 | OIDC 回调 `https://你的域名/api/auth/oidc/callback` |
| `OIDC_SUCCESS_REDIRECT` | `/` | OIDC 登录成功后跳转路径 |
| `OIDC_ACCOUNT_GITHUB_CONNECTOR_ID` | 无 | 账户中心绑定 GitHub 专用 IdP 连接器 ID（GitHub 单回调位，登录与绑定需两个 OAuth App/连接器） |
| `OAUTH_PROXY_URL` | 无 | 直连 Google/GitHub 不通时的出站代理 `http://user:pass@host:port` |
| `HTTPS_PROXY` | 无 | `OAUTH_PROXY_URL` 的兜底别名 |
| `PASSKEY_RP_ID` | 从请求域名推导 | Passkey 依赖方域名，一般不用填；换域名需重新绑定 |
| `PASSKEY_ORIGIN` | 从请求推导 | Passkey 来源，如 `https://你的域名` |
| `PASSKEY_RP_NAME` | `GeekNav` | Passkey 显示名称 |

### Docker 管理 / Agent / 监控

| 变量 | 默认 | 作用 |
|---|---|---|
| `OPS_WRITE_ENABLED` | `false` | 允许容器/Compose 写操作（仍需页面确认 + 审计） |
| `OPS_TERMINAL_ENABLED` | `false` | 允许容器终端 |
| `OPS_ALLOW_LOCAL_SOCKET` | `false` | 管理部署机本机 Docker（还需把 docker.sock 挂进 app 容器） |
| `OPS_DOCKER_SOCKET` | `/var/run/docker.sock` | 本机 Docker socket 路径 |
| `OPS_DOCKER_MOCK` | `false` | Docker 演示假数据，仅开发/截图用 |
| `OPS_CONNECT_TIMEOUT_MS` | `8000` | SSH/Docker 连接超时（毫秒） |
| `OPS_REQUEST_TIMEOUT_MS` | `15000` | SSH/Docker 请求超时（毫秒） |
| `OPS_DEPLOY_TIMEOUT_MS` | `180000` | Compose 部署超时（毫秒） |
| `AGENT_PUBLIC_URL` | 无 | Agent 反连直连地址 `ws(s)://直连域名:端口`，必须直连不能走 CDN |
| `AGENT_LAN_URL` | 无 | Agent 内网地址，仅管理员可见 |
| `AGENT_SCRIPT_PATH` | 镜像内 `/app/agent` | Agent 安装脚本路径覆盖，一般不用改 |
| `AGENT_BIN_DIR` | 镜像内 `/app/agent-bin` | Agent 静态二进制目录覆盖，一般不用改 |
| `MONITOR_RETENTION_DISABLED` | `false` | 设 `true` 关监控数据保留/降采样定时任务 |
| `MONITOR_RETENTION_INTERVAL_MS` | `600000` | 监控保留任务间隔（毫秒） |
| `NEZHA_CHECKER_DISABLED` | `false` | 设 `true` 关服务监控检查器 |

> `DB_TYPE=mysql` 时 `DB_HOST/DB_USER/DB_PASSWORD/DB_NAME` 缺一即启动报错，看 `docker compose logs app`。生产禁用 `DB_SYNCHRONIZE`。

## 鉴权

- 默认本地登录：邮箱密码 / 邮箱验证码（SMTP 或 Resend）/ Google / GitHub / Passkey，首次登录自动建号
- 管理员只在首启创建；重启或改 `.env` 的 `ADMIN_PASSWORD` 不覆盖已有密码
- OIDC 单点登录（如 Logto）：`OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI` 四项齐全才启用，启用后点登录直跳 IdP；回调 `https://你的域名/api/auth/oidc/callback`，需在 IdP 登记

## MySQL / Redis

> [!WARNING]
> 切换数据库不自动迁移数据：切到 MySQL 是空库（重新种种子），原 SQLite 数据仍在卷里。切换前先备份。

内置 MySQL：`.env` 设 `DB_TYPE=mysql`、`DB_HOST=mysql`、`DB_PORT=3306`、`DB_USER=geeknav`、`DB_PASSWORD=<强密码>`、`DB_NAME=geeknav`、`DB_MIGRATIONS_RUN=true`，再把片段加到 `compose.yml` 的 `services:` 下、`volumes:` 下加 `geeknav-mysql:`：

```yaml
  mysql:
    image: mysql:8.0
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: ${DB_NAME:-geeknav}
      MYSQL_USER: ${DB_USER:-geeknav}
      MYSQL_PASSWORD: ${DB_PASSWORD:?请在 .env 设置 DB_PASSWORD}
      MYSQL_RANDOM_ROOT_PASSWORD: "yes"
    command: ["--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--default-authentication-plugin=mysql_native_password"]
    volumes: [geeknav-mysql:/var/lib/mysql]
```

外部 MySQL（5.7+ / 8.0）：建独立库与专用账号，`.env` 同上但 `DB_HOST` 填容器可达的主机（不要填 `127.0.0.1`，那是容器自身）。

外部 Redis：`.env` 设 `REDIS_URL=redis://:密码@redis.example.com:6379/0`；Compose 可同时删掉 `redis` 服务、`depends_on` 与 `geeknav-redis` 卷。

```bash
docker compose up -d
```

## 备份 / 升级

备份对象：`geeknav-data` 卷 + `.env`（`MASTER_KEY` 与备份分开存）；内置 MySQL 另备份 `geeknav-mysql` 卷。`geeknav-redis` 无需备份。

```bash
# 备份
docker compose stop app
docker run --rm -v geeknav-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/geeknav-data-$(date +%F).tar.gz -C /data .
docker compose start app

# 恢复到空卷
docker volume create geeknav-data
docker run --rm -v geeknav-data:/data -v "$PWD":/backup alpine \
  tar xzf /backup/geeknav-data-YYYY-MM-DD.tar.gz -C /data

# 升级（三选一）
sh install.sh
docker compose pull && docker compose up -d
```

## 反代

- 面板域名可走 CDN/反代；HTTPS 时设 `COOKIE_SECURE=true`、`TRUST_PROXY=1`、`CORS_ORIGINS=https://你的域名`
- `AGENT_PUBLIC_URL` 必须直连，不能走 CDN；公网建议 `wss://` + 正规证书；不要填内网 IP（内网地址用 `AGENT_LAN_URL`，仅管理员可见）

## 安全门控（默认全关）

- `OPS_WRITE_ENABLED`：容器/Compose 写操作（仍需页面确认 + 审计）
- `OPS_TERMINAL_ENABLED`：容器终端
- `OPS_ALLOW_LOCAL_SOCKET`：管理部署机本机 Docker（需把 docker.sock 挂进 app 容器）
- 被管服务器在个人中心添加：Agent 反连一条命令安装，或 SSH 接入；监控默认开，Docker 读/写/终端默认关
