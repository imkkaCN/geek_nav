**简体中文** | [ English ](docs/readme/README.en.md) | [ 日本語 ](docs/readme/README.ja.md) | [ 한국어 ](docs/readme/README.ko.md) | [ Español ](docs/readme/README.es.md) | [ Français ](docs/readme/README.fr.md) | [ Deutsch ](docs/readme/README.de.md) | [ Português ](docs/readme/README.pt.md) | [ Русский ](docs/readme/README.ru.md)

<div align="center">

![GeekNav logo](docs/assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](docs/deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](docs/deployment.md)

自托管服务器 / NAS 导航面板，集 Docker 管理与监控于一体，浏览器首页。

> [!IMPORTANT]
> 项目向开源方向整理中，仓库暂未公开，功能与部署方式可能随版本变化。

🌐 效果站点：[nav.imkka.cn](https://nav.imkka.cn) · [公开状态页](https://nav.imkka.cn/status/imkka)

## 😎 特点

- 🍉 黑白极简界面，深/浅色，移动端适配
- 🧭 分组 + 多层嵌套文件夹（空文件夹也保留），宫格/文件夹竖排列表可切换，拖拽排序、长按编辑
- 🔀 内网 / 外网双地址一键切换
- 🌐 公共 + 私有资源多用户隔离
- 🔍 搜索直达网页，支持书签导入
- 🐳 Docker 管理：启停、日志、终端、部署
- 📈 服务器与服务监控、告警、公开状态页
- 🤖 Agent 反连或 SSH 接入，一条命令安装
- 🧩 提示词 / Skill / 知识库 / 待办
- 🔐 本地登录或 OIDC 单点登录，9 种界面语言

## 🖼️ 预览截图

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](docs/assets/home-dark.png) | ![GeekNav light](docs/assets/home-light.png) | ![GeekNav mobile](docs/assets/home-mobile.png) |

## 🐳 快速部署

默认零配置：SQLite + 内置 Redis，无 `.env` 也能启动；管理员未配时自动生成并打印到日志，访问 <http://127.0.0.1:2027>。

### 一键安装脚本（推荐）

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

### Docker Compose

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
```

### docker run 单容器

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 鉴权

- 默认本地登录：邮箱密码 / 邮箱验证码（SMTP 或 Resend）/ Google / GitHub / Passkey，首次登录自动建号
- 外接 OIDC 单点登录（如 Logto）：四项齐全才启用，启用后点登录直跳 IdP，不再显示本地登录卡

| 参数 | 说明 |
| --- | --- |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | 首个管理员；不配自动生成并打印到日志 |
| `OIDC_ISSUER` | IdP issuer，如 `https://auth.example.com/oidc` |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | OIDC 客户端凭据 |
| `OIDC_REDIRECT_URI` | 回调 `https://你的域名/api/auth/oidc/callback`，需在 IdP 登记 |

其余登录与全部参数见[部署文档](docs/deployment.md)。

## 🤖 AI 集成

顶栏右上角「AI 接入」→ API 令牌，创建令牌（知识库 / 书签 / 提示词 / Skill / 待办五类读写勾选、有效期可选 7/30/60/90 天/自定义/永不过期，服务器相关永远不开放），三种方式让 AI 帮你整理内容，选一种适合你的：

1. **粘贴导入（聊天 AI）**：豆包等聊天 AI 装不了 Skill，用「粘贴导入」复制话术给它整理，复制回来预览确认写入，免费不用令牌。或用**内置助手**：站内填自己的模型 Key 直接对话，写入前确认卡。
2. **一键复制 API 文档**：复制出来就是完整文档+使用指令，粘贴给任何 AI 工具、再给它令牌就能直接调；刚创建令牌时可复制带真实令牌的版本。
3. **装 Skill**：下载 [`skills/geeknav`](skills/geeknav)（站内令牌区也可下载 zip），放到 AI 工具的 skills 目录，配环境变量 `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN`。之后把一堆链接、待办、文档丢给它说「整理放进 nav」，它会分类去重、批量写入五类内容；本地已装的 Skill 可用 `scripts/geeknav.py sync-skills` 整包同步（SKILL.md + scripts 等源码），Skill 详情页文件树可看源码、导出整包 zip。

不知道怎么和 AI 说？看[AI 接入使用指南](docs/ai-guide.md)：快速开始三步、场景话术库（整理书签/导入链接/提取待办/文档进知识库等）、安全与恢复、常见问题。接口细节见[个人内容 API 文档](docs/knowledge-base-api.md)。

## 📚 文档

- [部署](docs/deployment.md) · [架构](docs/architecture.md) · [本地开发](docs/development.md) · [AI 接入使用指南](docs/ai-guide.md) · [个人内容 API](docs/knowledge-base-api.md)
- [参与开发](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [更新日志](CHANGELOG.md) · [路线图](ROADMAP.md)

## ❤️ 致谢

形态与功能参考以下开源项目，代码为独立实现：

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI 基于 [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

作者：**imkkaCN** · [GitHub](https://github.com/imkkaCN) · [仓库](https://github.com/imkkaCN/geek_nav) · [作者主页](https://imkka.cn)

## 📄 许可

[Apache License 2.0](LICENSE) © 2026 imkkaCN
