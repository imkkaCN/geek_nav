[ 简体中文 ](../../README.md) | **English** | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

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
- 🔐 Local sign-in (email password / email code / Google / GitHub / Passkey) or external OIDC SSO (e.g. Logto)
- 🌍 9 UI languages (简体中文 / English / 日本語 / 한국어 / Español / Français / Deutsch / Português / Русский)

## 🖼️ Preview Screenshots

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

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

- 🔐 Local sign-in is the default; setting all four OIDC parameters switches to SSO. See Authentication above and the deployment guide. The admin is created only on first start — restarting or changing `ADMIN_PASSWORD` in `.env` does not overwrite the existing password.
- MySQL: set `DB_TYPE=mysql` plus `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` in `.env` (startup fails if any is missing). Optional bundled-MySQL / external-Redis fragments are in the deployment guide; the default compose stays minimal.
- Upgrade: re-run `install.sh`, or `docker compose pull && docker compose up -d`. Back up the `geeknav-data` volume and `.env` first (store `MASTER_KEY` separately from backups).
- The panel domain may sit behind a CDN; the agent address `AGENT_PUBLIC_URL` must be direct, never via CDN (see the deployment guide).
- Write operations / terminal are off by default; enable `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` in `.env` as needed.

## 🔐 Authentication

By default GeekNav uses built-in local sign-in, with no external account system required:

- Email + password (enter email, then choose password or code)
- Email verification code (requires SMTP or Resend)
- Google / GitHub OAuth (account auto-created on first sign-in)
- Passkey (WebAuthn; relying-party settings are derived from the current domain by default)

You can instead connect a standard OIDC identity provider for SSO (Logto is tested). SSO is enabled only when all four OIDC parameters are set; sign-in then redirects straight to the IdP and the local login card is hidden. Identity and profile (avatar, nickname) are managed by the IdP, while GeekNav maps the verified email to a local shadow account that stores navigation, monitoring and other app data. Without OIDC configuration, local sign-in is used automatically — ideal for one-click installs and self-hosting.

| Parameter | Purpose |
| --- | --- |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First admin; auto-generated and printed to the log when unset |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `MAIL_FROM` | Email-code sending via SMTP (preferred) |
| `RESEND_API_KEY` / `MAIL_FROM` | Email-code sending via Resend |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` | Google sign-in; callback `https://your-domain/api/auth/google/callback` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_CALLBACK_URL` | GitHub sign-in; callback `https://your-domain/api/auth/github/callback` |
| `OIDC_ISSUER` | IdP issuer, e.g. Logto `https://auth.example.com/oidc` |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | OIDC client credentials |
| `OIDC_REDIRECT_URI` | OIDC callback `https://your-domain/api/auth/oidc/callback`; register it in the IdP |
| `OIDC_SUCCESS_REDIRECT` | Redirect path after OIDC sign-in, default `/` |
| `OIDC_ACCOUNT_GITHUB_CONNECTOR_ID` | Optional bind-only GitHub connector ID for the account center |
| `PASSKEY_RP_ID` / `PASSKEY_ORIGIN` / `PASSKEY_RP_NAME` | Passkey settings; usually unset, re-bind after changing domain |

See the [deployment guide](../deployment.en.md) for the full parameter list and defaults.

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
