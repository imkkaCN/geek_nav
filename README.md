**简体中文** | [ English ](docs/readme/README.en.md) | [ 日本語 ](docs/readme/README.ja.md) | [ 한국어 ](docs/readme/README.ko.md) | [ Español ](docs/readme/README.es.md) | [ Français ](docs/readme/README.fr.md) | [ Deutsch ](docs/readme/README.de.md) | [ Português ](docs/readme/README.pt.md) | [ Русский ](docs/readme/README.ru.md)

<p align="center"><img src="apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](docs/deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](docs/deployment.md)

一个自托管的服务器、NAS 导航面板，集 Docker 管理与监控于一体，浏览器首页。

> [!IMPORTANT]
> 项目正在向开源方向整理，仓库暂未公开；功能与部署方式可能随版本变化。

## 😎 特性

- 🍉 黑白极简界面，深/浅色与跟随系统，移动端适配
- 🧭 分组 + 文件夹导航，拖拽排序、右键菜单、长按编辑
- 🔀 内网 / 外网双地址一键切换，链接状态检测
- 🌐 公共资源 + 私有资源多用户隔离，公共内容可按用户隐藏
- 🔍 搜索框回车走所选搜索引擎，支持浏览器书签导入
- 🐳 Docker 管理：容器 / Compose 启停、日志、终端、部署
- 📈 服务器与服务监控：CPU/内存/磁盘/网络曲线、信号灯、告警通道
- 🤖 Agent 反连或 SSH 接入服务器，一条命令安装，能力分级授权
- 🧩 提示词 / Skill / 备忘 / 待办，卡片与列表双视图
- 🔐 本地登录（邮箱密码 / 邮箱验证码 / Google / GitHub / Passkey）或外接 OIDC 单点登录（如 Logto），二选一
- 🌍 9 种界面语言（简体中文 / English / 日本語 / 한국어 / Español / Français / Deutsch / Português / Русский）

## 🖼️ 预览截图

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](docs/assets/home-dark.png) | ![GeekNav light](docs/assets/home-light.png) | <img src="docs/assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 部署

默认零配置：SQLite（`/data/geeknav.db`）+ 内置 Redis，数据都在 `geeknav-data` 卷（数据库 + 上传图片）。管理员邮箱密码可选（不配自动生成并打印到日志），首次启动自动创建管理员，并写入默认种子常用网站（16 个文件夹 / 225 个站点，含本地图标）。三种方式任选其一，详版见 [部署文档](docs/deployment.md)。

### 方式一：一键安装脚本（推荐）

交互式（只问管理员邮箱与密码，其余密钥自动生成）：

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

非交互式：

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='change-me-please' APP_PORT=2027 sh install.sh
```

脚本默认装到 `./geeknav`（当前目录已有 `compose.yml` 时用当前目录，也可用 `INSTALL_DIR=/opt/geeknav` 指定）；重跑即升级，不丢数据与密钥。装完访问 <http://127.0.0.1:2027>。

### 方式二：Docker Compose

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
curl http://127.0.0.1:2027/api/health
```

没有 `.env` 也能启动：默认 SQLite + 内置 Redis，管理员自动生成（`admin@example.com` + 随机密码，看 `docker compose logs app`，登录后请修改）；想自己定管理员，写进可选 `.env` 或 `environment:`。详见 [部署文档](docs/deployment.md)。

### 方式三：docker run 单容器（镜像内嵌 Redis）

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

> 没配管理员时同样自动生成，看 `docker logs geeknav`。`MASTER_KEY` / `EMAIL_CODE_SECRET` 没配会自动生成并存数据卷。

### 说明

- 默认本地登录；配置 OIDC 四项后切换为单点登录，鉴权参数见上文与部署文档。管理员只在首次启动创建，重启或改 `.env` 的 `ADMIN_PASSWORD` 不会覆盖已有密码。
- 切 MySQL：`.env` 设 `DB_TYPE=mysql` 与 `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`（缺项启动报错）；内置 MySQL / 外部 Redis 的可选片段见部署文档，默认 compose 不含。
- 升级：重跑 `install.sh`，或 `docker compose pull && docker compose up -d`。升级前备份 `geeknav-data` 卷与 `.env`（`MASTER_KEY` 与备份分开保存）。
- 面板域名可走 CDN；Agent 反连地址 `AGENT_PUBLIC_URL` 必须直连，不能走 CDN（见部署文档）。
- 写操作 / 终端默认关闭，按需在 `.env` 打开 `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED`。

## 🔐 鉴权与登录

默认使用 GeekNav 自带本地登录，不依赖外部账号系统：

- 邮箱 + 密码（输入邮箱后选择密码或验证码）
- 邮箱验证码（需配置 SMTP 或 Resend）
- Google / GitHub OAuth（首次登录自动建号）
- Passkey（WebAuthn，默认按当前域名推导，一般不用填参数）

也可以外接标准 OIDC 身份提供商做单点登录（已实测 Logto）。四项参数齐全才启用；启用后点登录直接跳 IdP，不再显示本地登录卡。身份与头像、昵称等资料由 IdP 管理，GeekNav 按已验证邮箱映射本地影子账号保存导航、监控等业务数据。未配置 OIDC 时自动使用上面的本地登录，适合一键安装和开源自托管。

| 参数 | 说明 |
| --- | --- |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | 首个管理员；不配自动生成并打印到日志 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `MAIL_FROM` | 邮箱验证码发信（SMTP 优先） |
| `RESEND_API_KEY` / `MAIL_FROM` | 不用 SMTP 时的验证码发信 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` | Google 登录；回调 `https://你的域名/api/auth/google/callback` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_CALLBACK_URL` | GitHub 登录；回调 `https://你的域名/api/auth/github/callback` |
| `OIDC_ISSUER` | IdP issuer，如 Logto 的 `https://auth.example.com/oidc` |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | OIDC 客户端凭据 |
| `OIDC_REDIRECT_URI` | OIDC 回调 `https://你的域名/api/auth/oidc/callback`，需在 IdP 后台登记 |
| `OIDC_SUCCESS_REDIRECT` | OIDC 登录成功后跳转路径，默认 `/` |
| `OIDC_ACCOUNT_GITHUB_CONNECTOR_ID` | 可选；账户中心绑定 GitHub 专用连接器 ID（GitHub 单回调位，登录与绑定需两个连接器） |
| `PASSKEY_RP_ID` / `PASSKEY_ORIGIN` / `PASSKEY_RP_NAME` | Passkey 参数，一般不用填；换域名后需重新绑定 |

完整参数、默认值与部署注意事项见 [部署文档](docs/deployment.md)。

## 🎨 站点自定义

管理员登录后在「个人中心 → 管理员 → 站点设置」可改：站点标题、副标题、Icon、Favicon（支持上传）、页脚名称 / 介绍 / 链接 / 版权、备案号、联系方式、一言开关与接口。页脚底部的 GeekNav 仓库与作者主页署名暂不开放删除修改。

## 📚 文档

- [部署](docs/deployment.md) · [架构](docs/architecture.md) · [本地开发](docs/development.md)
- [参与开发](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [更新日志](CHANGELOG.md)

## 🧱 项目结构

- `apps/web-react` — React + TypeScript + Tailwind + shadcn/Animate/Cult 三层 UI
- `apps/api` — NestJS + TypeORM（SQLite 默认 / MySQL 可选）+ Redis；Agent 反连（Python / Go 静态二进制）

## 🏖️ 交流与作者

作者：**imkkaCN** · [GitHub](https://github.com/imkkaCN) · [仓库](https://github.com/imkkaCN/geek_nav) · [作者主页](https://hexkk.com)

## ❤️ 致谢

本项目在形态与功能上参考了以下优秀开源项目，代码为独立实现：

- [Sun-Panel](https://github.com/hslr-s/sun-panel) — 自托管导航面板形态
- [Nezha（哪吒监控）](https://github.com/naiba/nezha) — 服务器 / 服务监控与告警形态
- [Uptime Kuma](https://github.com/louislam/uptime-kuma) — 公开状态页与状态徽章形态

UI 基于以下开源库构建：[shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

## 📄 许可

暂未确定，正式开源时随仓库一并公布。
