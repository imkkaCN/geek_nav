[ 简体中文 ](../../README.md) | **English** | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="../../apps/web-react/public/logo-dark.png"><img src="../../apps/web-react/public/logo-light.png" width="96" alt="GeekNav logo"></picture></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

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
- 🔐 Admin email + password sign-in; optional email code, Google, GitHub and Passkey sign-in (accounts auto-created, no sign-up step)
- 🌍 9 UI languages (简体中文 / English / 日本語 / 한국어 / Español / Français / Deutsch / Português / Русский)

## 🖼️ Preview Screenshots

| Dark | Light |
| --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) |

## 🐳 Deployment

Zero configuration by default: SQLite (`/data/geeknav.db`) + built-in Redis, with all data in the `geeknav-data` volume (database + uploaded images). Admin email/password are optional (auto-generated and printed to the log when unset); the admin account is created on first start, together with the default seed sites (16 folders / 225 sites with local icons). Pick any of the three options below; see the [deployment guide](../deployment.en.md) for details.

### Option 1: One-click install script (recommended)

Interactive (asks only for the admin email and password; all other secrets are generated):

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

Non-interactive:

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='change-me-please' APP_PORT=2027 sh install.sh
```

Installs into `./geeknav` by default (the current directory if it already contains `compose.yml`, or set `INSTALL_DIR=/opt/geeknav`). Re-running upgrades in place without losing data or secrets. Then open <http://127.0.0.1:2027>.

### Option 2: Docker Compose

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
curl http://127.0.0.1:2027/api/health
```

No `.env` needed: SQLite + built-in Redis by default, and the admin account is auto-generated (`admin@example.com` + random password in `docker compose logs app`; change it after sign-in). Set your own admin via an optional `.env` or `environment:`. See the [deployment guide](../deployment.en.md).

### Option 3: Single container with docker run (Redis embedded in the image)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

> Without admin settings the account is auto-generated too — see `docker logs geeknav`. `MASTER_KEY` / `EMAIL_CODE_SECRET` are generated and persisted in the data volume when unset.

### Notes

- The admin signs in with email + password; email code / Google / GitHub / Passkey are optional. The admin is created only on first start — restarting or changing `ADMIN_PASSWORD` in `.env` does not overwrite the existing password.
- MySQL: set `DB_TYPE=mysql` plus `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` in `.env` (startup fails if any is missing). Optional bundled-MySQL / external-Redis fragments are in the deployment guide; the default compose stays minimal.
- Upgrade: re-run `install.sh`, or `docker compose pull && docker compose up -d`. Back up the `geeknav-data` volume and `.env` first (store `MASTER_KEY` separately from backups).
- The panel domain may sit behind a CDN; the agent address `AGENT_PUBLIC_URL` must be direct, never via CDN (see the deployment guide).
- Write operations / terminal are off by default; enable `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` in `.env` as needed.

## 🎨 Site Customization

Admins can change site title, subtitle, icon, favicon (upload supported), footer name/intro/links/copyright, filing numbers, contact info and the hitokoto toggle/API under Profile → Admin → Site Settings. The GeekNav repository and author-homepage credit at the very bottom of the footer cannot be removed or edited for now.

## 🧱 Project Structure

- `apps/web-react` — React + TypeScript + Tailwind + shadcn/Animate/Cult three-layer UI
- `apps/api` — NestJS + TypeORM (SQLite by default / MySQL optional) + Redis; agent reverse-connection (Python / Go static binary)

## 📚 Docs

- [Deployment](../deployment.en.md) · [Architecture](../architecture.md) · [Development](../development.md) (Chinese)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## 🏖️ Community & Author

Author：**imkkaCN** · [Repository](https://github.com/imkkaCN/geek_nav) · [Author homepage](https://hexkk.com)

## ❤️ Thanks

Form and features were inspired by these excellent open-source projects; the code is an independent implementation:

- [Sun-Panel](https://github.com/hslr-s/sun-panel) — self-hosted navigation panel form
- [Nezha](https://github.com/naiba/nezha) — server / service monitoring and alerting form
- [Uptime Kuma](https://github.com/louislam/uptime-kuma) — public status page and status badge form

UI built on: [shadcn/ui](https://ui.shadcn.com), [Animate UI](https://animate-ui.com), [Cult UI](https://www.cult-ui.com), [Radix UI](https://www.radix-ui.com), [Motion](https://motion.dev), [Lucide](https://lucide.dev), [Tailwind CSS](https://tailwindcss.com).

## 📄 License

To be decided; it will be published with the repository when the project goes open source.
