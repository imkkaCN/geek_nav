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

A self-hosted navigation panel where AI manages your collections — bookmarks, prompts, Skills, todos and a knowledge base in one place, plus server & Docker monitoring.

🌐 Live demo: [nav.imkka.cn](https://nav.imkka.cn) · [Public status page](https://nav.imkka.cn/status/imkka)

## 😎 Features

- 🤖 **AI manages your collections**: three ways, pick one — paste import (chat AIs like Doubao, free, no token), built-in assistant (your own model key, chat in-site), token + Skill (AI tools like Muse / Trae read & write directly)
- 🛟 **Undo AI mistakes**: automatic pre-write snapshots with one-click restore; idempotent imports never duplicate on retry; tokens only touch the five collection types, never servers
- 🧩 **Five collections, one site**: bookmarks / prompts / Skills / todos / knowledge base, detail views, unified search
- 📦 **Skills as packages**: import from GitHub with scripts source included, browse the file tree, check updates with diffs, sync locally installed Skills in one command
- 🧭 Groups + nested folders, relaxed/compact/list/folder views, drag to sort, bulk bookmark import
- 🐳 Server & Docker monitoring: status, logs, terminal, alerts, public status page; agent installs with one command
- 🔐 Multi-user private isolation; local sign-in / Google / GitHub / Passkey / OIDC SSO
- 🍉 Black-and-white UI, dark/light, mobile-ready, 9 UI languages
- 🫧 **Liquid-glass UI**: refractive glass + animated wallpapers (aurora / retro pixels / rays / waves / peaks / solid color / your own upload), glass can be switched off to save power; Nav-only / Nav + content / Full mode presets and a first-run tour
- ⏰ **Nothing slips**: todo due reminders (lead time configurable, sent once via alert channels); service monitors show SSL certificate days left, checked once a day with expiry alerts
- 📱 **Installable PWA**: "Install app" in settings, add to home screen for a full-screen app
- 🛠️ **Split admin panels**: Site / Sign-in / Mail / Users / Audit; OIDC, Google/GitHub, mail sending and open registration are configured in the admin UI and take effect on save — no env vars

## 🖼️ Preview

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| AI access | Skill collection |
| --- | --- |
| ![AI access](../assets/ai-dialog.png) | ![Skill collection](../assets/skill-files.png) |

| Server monitoring |
| --- |
| ![Server monitoring](../assets/monitor.png) |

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

## 🗺️ Roadmap (planned)

Features planned after v0.5.0, **with no promised dates or order** — priority discussion welcome in Issues. See [ROADMAP.md](../../ROADMAP.md) for details (Chinese).

- AI organize preview & confirm diff before bulk changes land
- Browser extension one-click save + mobile PWA share target, AI auto-classifies
- Remote MCP server for MCP-capable AI tools
- Semantic search / Q&A over bookmarks and knowledge base, with citations
- Dead-link detection with cleanup suggestions
- Duplicate merge suggestions for bookmarks and notes
- Daily digest: new items, due todos, service status
- More importers: Raindrop / Notion / Obsidian / browser history
- AI operation timeline: per-token write history tied to snapshots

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
