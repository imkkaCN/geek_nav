[ 简体中文 ](../../README.md) | **English** | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.en.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.en.md)

A self-hosted server & NAS navigation panel with Docker management and monitoring — your browser homepage.

> [!IMPORTANT]
> Being prepared for open source; the repository is not public yet and features/deployment may change between versions.

🌐 Live demo: [nav.imkka.cn](https://nav.imkka.cn) · [Public status page](https://nav.imkka.cn/status/imkka)

## 😎 Features

- 🍉 Black-and-white UI, dark/light, mobile-ready
- 🧭 Groups + folders, drag to sort, long-press to edit
- 🔀 LAN / WAN dual addresses, one-click switch
- 🌐 Public + private resources, multi-user isolation
- 🔍 Search the web, import browser bookmarks
- 🐳 Docker management: start/stop, logs, terminal, deploy
- 📈 Server & service monitoring, alerts, public status page
- 🤖 Agent reverse-connection or SSH, one-command install
- 🧩 Prompts / Skills / Notes / Todos
- 🔐 Local sign-in or OIDC SSO, 9 UI languages

## 🖼️ Preview

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

## 🐳 Quick Deploy

Zero configuration by default: SQLite + built-in Redis, no `.env` required; the admin is auto-generated and printed to the log when unset. Open <http://127.0.0.1:2027>.

### One-click install script (recommended)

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

### Single container (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Authentication

- Local sign-in by default: email password / email code (SMTP or Resend) / Google / GitHub / Passkey, account auto-created on first sign-in
- External OIDC SSO (e.g. Logto): enabled only when all four parameters are set; sign-in then redirects straight to the IdP

| Parameter | Purpose |
| --- | --- |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First admin; auto-generated and printed to the log when unset |
| `OIDC_ISSUER` | IdP issuer, e.g. `https://auth.example.com/oidc` |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | OIDC client credentials |
| `OIDC_REDIRECT_URI` | Callback `https://your-domain/api/auth/oidc/callback`; register it in the IdP |

See the [deployment guide](../deployment.en.md) for all sign-in and configuration parameters.

## 🤖 AI Integration

Three ways to let AI organize your content — pick one: **Paste import** for chat AIs (copy a prompt, paste the result back, preview and confirm; free, no token), **built-in assistant** (bring your own model key, chat in-site, writes need your confirmation), or **API token / Skill** for AI tools (scoped tokens for bookmarks/prompts/Skills/todos/knowledge base, one-click copy of the full API docs, or install the GeekNav Skill; sync local Skills as full packages with source files). Bulk writes auto-snapshot first and are idempotent.

## 📚 Docs

- [Deployment](../deployment.en.md) · [Personal Content API](../knowledge-base-api.en.md) · [Architecture](../architecture.md) · [Development](../development.md) (Chinese)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Thanks

Form and features inspired by these open-source projects; the code is an independent implementation:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI built on [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Author: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 License

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
