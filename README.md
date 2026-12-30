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

自托管导航，让 AI 帮你管收藏：书签、提示词、Skill、待办、知识库一个站放下，兼服务器与 Docker 监控。

🌐 效果站点：[nav.imkka.cn](https://nav.imkka.cn) · [公开状态页](https://nav.imkka.cn/status/imkka)

## 😎 特点

- 🤖 **AI 管收藏**：三种方式选一种——粘贴导入（豆包等聊天 AI，免费不用令牌）、内置助手（填自己的模型 Key 站内对话）、令牌 + Skill（Muse / Trae 等 AI 工具直接读写）
- 🛟 **整理错了能恢复**：批量写入前自动存快照，一键恢复；幂等导入断网重试不重复；令牌只能碰五类收藏，服务器相关永远不开放
- 🧩 **五类收藏一个站**：书签 / 提示词 / Skill / 待办 / 知识库，点开看详情，搜索一起出结果
- 📦 **Skill 整包收藏**：GitHub 链接导入含 scripts 源码，文件树看代码，检查更新看差异，本地已装一键同步
- 🧭 分组 + 多层嵌套文件夹，宽松/紧凑/列表/文件夹四档视图切换，拖拽排序，浏览器书签批量导入
- 🐳 服务器与 Docker 监控：状态、日志、终端、告警、公开状态页，Agent 反连一条命令安装
- 🔐 多用户私有隔离，本地登录 / Google / GitHub / Passkey / OIDC 单点登录
- 🍉 黑白极简界面，深/浅色，移动端适配，9 种界面语言
- 🫧 **液态玻璃 UI**：折射玻璃 + 动态壁纸（极光/复古像素/流光/波浪/山峦/纯色/自定义上传），设置里可一键关玻璃省电；纯享导航 / 导航+内容 / 全功能三档模式预设，首次打开有功能引导
- ⏰ **提醒不漏**：待办到期通知（提前量可选，走告警通道只发一次）；服务监控显示 SSL 证书剩余天数，一天查一次、临期告警
- 📱 **可安装为应用（PWA）**：设置里「安装应用」，手机添加到主屏幕全屏打开
- 🛠️ **管理员后台拆分**：站点 / 登录 / 邮件 / 用户 / 审计分开管；统一账号（OIDC）、Google/GitHub、发信、开放注册都在后台填，保存即生效，不用改环境变量

## 🖼️ 预览截图

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](docs/assets/home-dark.png) | ![GeekNav light](docs/assets/home-light.png) | ![GeekNav mobile](docs/assets/home-mobile.png) |

| AI 接入 | Skill 收藏 |
| --- | --- |
| ![AI 接入](docs/assets/ai-dialog.png) | ![Skill 收藏](docs/assets/skill-files.png) |

| 服务器监控 |
| --- |
| ![服务器监控](docs/assets/monitor.png) |

## 🐳 快速部署

默认零配置：SQLite + 内置 Redis，无 `.env` 也能启动；管理员未配时自动生成并打印到日志，访问 <http://127.0.0.1:2027>。

### 一键安装脚本（推荐）

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

### Docker Compose

把下面内容存为 `compose.yml`，直接复制就能用（零环境变量）：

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

### docker run 单容器

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 鉴权

- 点登录先弹选择框：统一账号（OIDC）/ 本站邮箱密码或验证码 / Google / GitHub / Passkey，首次登录自动建号，不直接跳转
- 统一账号、Google/GitHub、开放注册在 **个人中心 → 管理员 → 登录配置** 里填，发信（SMTP/Resend）在 **邮件配置** 里填，保存即生效，不用改环境变量；回调地址后台自动拼好，复制到身份服务登记即可
- 首个管理员自动生成并打印到日志（也可用 `ADMIN_EMAIL` / `ADMIN_PASSWORD` 指定）

详见[部署文档](docs/deployment.md)。

## 🤖 AI 集成

顶栏右上角「AI 接入」→ API 令牌，创建令牌（知识库 / 书签 / 提示词 / Skill / 待办五类读写勾选、有效期可选 7/30/60/90 天/自定义/永不过期，服务器相关永远不开放），三种方式让 AI 帮你整理内容，选一种适合你的：

1. **粘贴导入（聊天 AI）**：豆包等聊天 AI 装不了 Skill，用「粘贴导入」复制话术给它整理，复制回来预览确认写入，免费不用令牌。或用**内置助手**：站内填自己的模型 Key 直接对话，写入前确认卡。
2. **一键复制 API 文档**：复制出来就是完整文档+使用指令，粘贴给任何 AI 工具、再给它令牌就能直接调；刚创建令牌时可复制带真实令牌的版本。
3. **装 Skill**：下载 [`skills/geeknav`](skills/geeknav)（站内令牌区也可下载 zip），放到 AI 工具的 skills 目录，配环境变量 `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN`。之后把一堆链接、待办、文档丢给它说「整理放进 nav」，它会分类去重、批量写入五类内容；本地已装的 Skill 可用 `scripts/geeknav.py sync-skills` 整包同步（SKILL.md + scripts 等源码），Skill 详情页文件树可看源码、导出整包 zip。

不知道怎么和 AI 说？看[AI 接入使用指南](docs/ai-guide.md)：快速开始三步、场景话术库（整理书签/导入链接/提取待办/文档进知识库等）、安全与恢复、常见问题。接口细节见[个人内容 API 文档](docs/knowledge-base-api.md)。

## 🗺️ 路线图（计划中）

v0.6.0 之后想做的 feature，**不承诺具体时间与顺序**，欢迎在 Issue 里讨论优先级。完整说明见 [ROADMAP.md](ROADMAP.md)。

- AI 整理预览确认 diff：批量整理前先看移动/重命名/删除清单，确认再落库
- 浏览器扩展一键收藏 + 移动端 PWA 分享（PWA 安装已支持），AI 自动归类
- 远程 MCP：支持 MCP 的 AI 工具原生调用五类收藏
- 语义搜索 / 问答：自然语言提问，引用原文出处
- 死链检测：定期检查书签可达性，标记失效并给建议
- 重复合并建议：重复/近似书签与知识条目一键合并
- 每日摘要：新增内容、待办到期、服务状态汇总
- 更多导入源：Raindrop / Notion / Obsidian / 浏览器历史
- AI 操作时间线：每个令牌的写入历史与对应快照，可审计回溯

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
