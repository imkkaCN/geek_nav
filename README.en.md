[ 简体中文 ](README.md) | **English** | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="apps/web-react/public/logo-dark.svg" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](.env.example)

A self-hosted server & NAS navigation panel with Docker management and monitoring — your browser homepage.

> [!IMPORTANT]
> The project is being prepared for open source; the repository is not public yet and features/deployment may change between versions.

## 😎 Features

- 🍉 Minimal black-and-white UI, dark/light/system theme, mobile friendly
- 🧭 Groups + folders, drag to sort, context menus, long-press to edit
- 🔀 LAN / WAN dual addresses with one-click switch and link status checks
- 🌐 Public + private resources with multi-user isolation; public items can be hidden per user
- 🔍 Search box runs the selected search engine on Enter; browser bookmark import
- 🐳 Docker management: containers / Compose start-stop, logs, terminal, deploy
- 📈 Server & service monitoring: CPU/memory/disk/network charts, signal lights, alert channels
- 🤖 Agent reverse-connection or SSH to add servers, one-command install, capability tiers
- 🧩 Prompts / Skills / Notes / Todos with card & list views
- 🔐 Email code, Google, GitHub and Passkey sign-in (accounts auto-created, no sign-up step)
- 🌍 9 UI languages (简体中文 / English / 日本語 / 한국어 / Español / Français / Deutsch / Português / Русский)

## 🖼️ Preview Screenshots

| Dark | Light |
| --- | --- |
| ![GeekNav dark](docs/assets/home-dark.png) | ![GeekNav light](docs/assets/home-light.png) |

## 🐳 Deployment

Single-container deployment (frontend + API on one port); database and Redis use your existing instances (MySQL 5.7+ / Redis, dedicated database and account):

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- The panel domain may sit behind a CDN; the agent address `AGENT_PUBLIC_URL` must be direct, never via CDN (see `.env.example`).
- Write operations / terminal are off by default; enable `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` in `.env` as needed.
- Local Docker socket is off by default; set `OPS_ALLOW_LOCAL_SOCKET=true` if required.
- `MASTER_KEY` encrypts server credentials — store it separately from database backups.

## 🎨 Site Customization

Admins can change site title, subtitle, icon, favicon (upload supported), footer name/intro/links/copyright, filing numbers, contact info and the hitokoto toggle/API under Profile → Admin → Site Settings. The GeekNav repository and author-homepage credit at the very bottom of the footer cannot be removed or edited for now.

## 🧱 Project Structure

- `apps/web-react` — React + TypeScript + Tailwind + shadcn/Animate/Cult three-layer UI
- `apps/api` — NestJS + TypeORM (MySQL) + Redis; agent reverse-connection (Python / Go static binary)

## 📚 Docs

- [Deployment](docs/deployment.md) · [Architecture](docs/architecture.md) · [Development](docs/development.md) (Chinese)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

## 🏖️ Community & Author

Author：**imkkaCN** · [Repository](https://github.com/imkkaCN/geek_nav) · [Author homepage](https://hexkk.com)

## ❤️ Thanks

The navigation form was inspired by excellent self-hosted panels such as [Sun-Panel](https://github.com/hslr-s/sun-panel).

## 📄 License

To be decided; it will be published with the repository when the project goes open source.
