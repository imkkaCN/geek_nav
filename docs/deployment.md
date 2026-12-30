# 部署

English: [deployment.en.md](deployment.en.md)

前置：Docker + Docker Compose，一个空闲端口（默认 `2027`）。默认零配置：SQLite + 内置 Redis，不用写任何环境变量就能启动；管理员自动生成（`admin@example.com` + 随机密码）并打印到日志。数据在 `geeknav-data` 卷 `/data`（数据库、上传图片、自动生成的密钥）。

## 各版本怎么选（Docker / fpk / spk / ipk）

| 版本 | 适用 | 状态 |
|---|---|---|
| Docker 镜像（amd64 + arm64） | 任意 Docker 机器/NAS，含 arm64 设备 | ✅ 正式，本文档即此版 |
| fpk（飞牛 fnOS 原生版，x86_64） | 飞牛应用中心安装，桌面网关 + 直连双入口、安装向导 | ✅ 已打包，见 `deploy/fnos-native/` |
| spk（群晖）/ ipk（OpenWrt） | — | 🚧 未提供，群晖用 Docker 版 |

详见 [deploy/README.md](../deploy/README.md)。

## Docker Compose（推荐）

把下面内容存为 `compose.yml`，直接复制就能用：

```yaml
services:
  geeknav:
    image: ghcr.io/imkkacn/geek_nav:latest
    container_name: geeknav
    restart: unless-stopped
    ports:
      - "2027:2027"
    volumes:
      - geeknav-data:/data
volumes:
  geeknav-data:
```

```bash
docker compose up -d
docker compose logs geeknav | grep 默认管理员
```

访问 <http://127.0.0.1:2027>，用日志里的管理员账号登录，**上线后立即改密码**。想换端口改映射左侧，如 `"8080:2027"`。

## docker run 单容器

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
docker logs geeknav | grep 默认管理员
```

## 一键安装脚本

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

交互式只问管理员邮箱与密码；重跑即升级，不丢数据。

## 配置：都在后台，不用改环境变量

登录后进 **个人中心 → 管理员**（站点设置 / 登录配置 / 邮件配置 / 用户管理 / 操作审计分开），下面这些直接在页面里填，保存即生效、不用重启：

| 配置 | 说明 |
|---|---|
| 统一账号登录（OIDC，登录配置页） | Issuer / Client ID / Secret / 显示名称 / 启用开关，带 discovery 测试按钮。配好后登录框置顶「使用{显示名称}登录」，用户点了才跳转，不直接跳走 |
| Google / GitHub 登录（登录配置页） | Client ID / Secret / 启用开关 |
| 发信（邮箱验证码，邮件配置页） | SMTP（主机/端口/用户名/密码）或 Resend Key，二选一 + 发件人，带发送测试邮件 |
| 开放注册（登录配置页） | 关掉后隐藏本站注册入口并拒绝新注册；统一账号/Google/GitHub 登录仍可自动建号 |
| 站点标题 / 图标 / 页脚 / 备案号 | 站点设置页 |

回调地址不用填：后台按当前访问域名自动拼好并只读展示，复制到身份服务（IdP / Google / GitHub）的回调登记处即可，如 `https://你的域名/api/auth/oidc/callback`。

密钥（Client Secret、SMTP 密码、Resend Key）加密存数据库，后台只显示掩码，留空保存 = 不改。

> 环境变量覆盖（可选）：老部署在环境变量里配了 `OIDC_*` / `GOOGLE_*` / `GITHUB_*` / `SMTP_*` / `RESEND_API_KEY` / `MAIL_FROM` 的继续生效，后台对应项显示「已由环境变量锁定」只读。新部署不用配这些。

## 高级环境变量（一般不用碰）

只有切数据库、外部 Redis、反代等部署层面的事才需要。写进 compose 的 `environment:` 或同目录 `.env`（参考 [.env.example](../.env.example)）。

| 变量 | 默认 | 作用 |
|---|---|---|
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | 自动生成并打印日志 | 首个管理员；只在首启生效，重启不覆盖已有密码 |
| `DB_TYPE` | `sqlite` | 切 MySQL 设 `mysql`，并填 `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` |
| `REDIS_URL` | 内置 Redis | 外部 Redis，如 `redis://:密码@host:6379/0` |
| `MASTER_KEY` | 自动生成存 `/data/.master-key` | 凭据/密钥加密主密钥；自己配了要保存好，换了已存密钥解不开 |
| `COOKIE_SECURE` / `TRUST_PROXY` | `false` / 无 | HTTPS 反代/CDN 后设 `true` / `1` |
| `AGENT_PUBLIC_URL` | 无 | Agent 反连直连地址 `ws(s)://直连域名:端口`，必须直连不能走 CDN；内网地址用 `AGENT_LAN_URL`（仅管理员可见） |
| `GEEKNAV_DIRECT_BASE_URL` | 无 | 网关入口（如飞牛桌面）时 Agent/Skill 命令默认直连基址 `http://NAS_IP:端口`，界面可切换外网域名；飞牛包自动注入 |
| `OPS_ALLOW_LOCAL_SOCKET` | `false` | 管理部署机本机 Docker（还需把 docker.sock 挂进容器） |
| `ANALYTICS_SCRIPT_URL` / `ANALYTICS_WEBSITE_ID` | 无（默认关） | 自有访问统计（如 Umami），两项都配才注入 |

## 鉴权

- 点登录先弹选择框：统一账号（配了才有）/ 本站邮箱密码或验证码 / Google / GitHub / Passkey，首次登录自动建号
- 管理员只在首启创建；改环境变量不覆盖已有密码

## MySQL / Redis

> [!WARNING]
> 切换数据库不自动迁移数据：切到 MySQL 是空库，原 SQLite 数据仍在卷里。切换前先备份。

外部 MySQL（5.7+ / 8.0）：建独立库与专用账号，在 compose 里加环境变量：

```yaml
    environment:
      DB_TYPE: mysql
      DB_HOST: mysql.example.com   # 容器可达的主机，不要填 127.0.0.1
      DB_PORT: "3306"
      DB_USER: geeknav
      DB_PASSWORD: <强密码>
      DB_NAME: geeknav
```

外部 Redis：加 `REDIS_URL: redis://:密码@redis.example.com:6379/0`，内嵌 Redis 自动停用。

## 备份 / 升级

备份对象：`geeknav-data` 卷（`MASTER_KEY` 与备份分开存更稳妥）。

```bash
# 备份
docker compose stop geeknav
docker run --rm -v geeknav-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/geeknav-data-$(date +%F).tar.gz -C /data .
docker compose start geeknav

# 升级
docker compose pull && docker compose up -d
```

## 反代

- 面板域名可走 CDN/反代；HTTPS 时设 `COOKIE_SECURE=true`、`TRUST_PROXY=1`
- `AGENT_PUBLIC_URL` 必须直连，不能走 CDN；公网建议 `wss://` + 正规证书；不要填内网 IP（内网地址用 `AGENT_LAN_URL`，仅管理员可见）

## 安全门控（默认全关）

- Docker 写操作 / 终端：个人中心服务器设置里开（仍需页面确认 + 审计）
- `OPS_ALLOW_LOCAL_SOCKET`：管理部署机本机 Docker（需把 docker.sock 挂进容器，部署者显式开启）
- 被管服务器在个人中心添加：Agent 反连一条命令安装，或 SSH 接入
