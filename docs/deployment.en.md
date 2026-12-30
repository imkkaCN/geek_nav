# Deployment

中文：[deployment.md](deployment.md)

Prerequisites: Docker + Docker Compose and a free port (default `2027`). Zero configuration by default: SQLite + built-in Redis, no environment variables required; the admin is auto-generated (`admin@example.com` + random password) and printed to the log. Data lives in the `geeknav-data` volume at `/data`.

## Which package (Docker / fpk / spk / ipk)

| Package | For | Status |
|---|---|---|
| Docker image (amd64 + arm64) | Any Docker host/NAS, including arm64 | ✅ Released; this document |
| fpk (native fnOS, x86_64) | fnOS app center, gateway + direct entry, install wizard | ✅ Packaged, see `deploy/fnos-native/` |
| spk (Synology) / ipk (OpenWrt) | — | 🚧 Not provided; use Docker on Synology |

See [deploy/README.md](../deploy/README.md).

## Docker Compose (recommended)

Save this as `compose.yml` — copy, paste, run:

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
docker compose logs geeknav | grep -i admin
```

Open <http://127.0.0.1:2027>, sign in with the admin from the log, and **change the password right away**. To use another port, change the left side of the mapping, e.g. `"8080:2027"`.

## Single container (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
docker logs geeknav | grep -i admin
```

## One-click install script

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

## Configuration: in the admin panel, not env vars

Sign in and open **Profile → Admin** (split into Site / Sign-in / Mail / Users / Audit panels). These are filled in on the page and take effect immediately, no restart:

| Setting | Notes |
|---|---|
| Unified account sign-in (OIDC, Sign-in panel) | Issuer / Client ID / Secret / display name / enable toggle, with a discovery test button. The sign-in dialog shows "Sign in with {display name}" on top; users choose, nothing redirects automatically |
| Google / GitHub sign-in (Sign-in panel) | Client ID / Secret / enable toggle |
| Mail (email codes, Mail panel) | SMTP (host/port/user/password) or a Resend key, plus the From address; includes a send-test-email button |
| Open registration (Sign-in panel) | Off hides local registration and rejects new local sign-ups; unified/Google/GitHub sign-in can still auto-provision |
| Site title / icon / footer / ICP | Site panel |

Callback URLs are derived from your domain and shown read-only in the panel — copy them into your identity provider, e.g. `https://your-domain/api/auth/oidc/callback`.

Secrets (client secrets, SMTP password, Resend key) are stored encrypted; the panel only shows a mask, and leaving a field empty keeps the saved value.

> Env override (optional): existing deployments that set `OIDC_*` / `GOOGLE_*` / `GITHUB_*` / `SMTP_*` / `RESEND_API_KEY` / `MAIL_FROM` keep working; those fields show as locked in the panel. New deployments don't need them.

## Advanced environment variables (rarely needed)

Only for deployment-level concerns. Put them in compose `environment:` or a `.env` file (see [.env.example](../.env.example)).

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | auto-generated, printed to log | First admin; first boot only |
| `DB_TYPE` | `sqlite` | Set `mysql` plus `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` |
| `REDIS_URL` | built-in Redis | External Redis, e.g. `redis://:password@host:6379/0` |
| `MASTER_KEY` | auto-generated in `/data/.master-key` | Encryption master key; keep it safe, rotating breaks stored secrets |
| `COOKIE_SECURE` / `TRUST_PROXY` | `false` / unset | Behind HTTPS reverse proxy/CDN set `true` / `1` |
| `AGENT_PUBLIC_URL` | unset | Agent direct-connect URL `ws(s)://direct-domain:port`, must bypass CDN; LAN URL via `AGENT_LAN_URL` (admin only) |
| `GEEKNAV_DIRECT_BASE_URL` | unset | Direct base URL `http://NAS_IP:port` used by default in Agent/Skill commands behind a gateway entry (e.g. fnOS desktop); external domain selectable in UI; auto-injected by the fnOS package |
| `OPS_ALLOW_LOCAL_SOCKET` | `false` | Manage the host's Docker (also mount docker.sock) |
| `ANALYTICS_SCRIPT_URL` / `ANALYTICS_WEBSITE_ID` | unset (off) | Your own analytics (e.g. Umami); both required |

## Auth

- Sign-in opens a chooser: unified account (if configured) / local email password or code / Google / GitHub / Passkey; first sign-in auto-provisions
- The admin is created on first boot only; changing env vars never overwrites an existing password

## MySQL / Redis

> [!WARNING]
> Switching databases does not migrate data: MySQL starts empty, SQLite data stays in the volume. Back up first.

External MySQL (5.7+ / 8.0): create a database and user, then add to compose:

```yaml
    environment:
      DB_TYPE: mysql
      DB_HOST: mysql.example.com   # reachable from the container, not 127.0.0.1
      DB_PORT: "3306"
      DB_USER: geeknav
      DB_PASSWORD: <strong-password>
      DB_NAME: geeknav
```

External Redis: add `REDIS_URL: redis://:password@redis.example.com:6379/0`; the embedded Redis turns off automatically.

## Backup / upgrade

Back up the `geeknav-data` volume (keep `MASTER_KEY` separate for extra safety).

```bash
docker compose stop geeknav
docker run --rm -v geeknav-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/geeknav-data-$(date +%F).tar.gz -C /data .
docker compose start geeknav

# Upgrade
docker compose pull && docker compose up -d
```

## Reverse proxy

- The panel domain can sit behind a CDN/reverse proxy; with HTTPS set `COOKIE_SECURE=true`, `TRUST_PROXY=1`
- `AGENT_PUBLIC_URL` must connect directly, never through a CDN; use `wss://` with a real certificate in production

## Safety gates (off by default)

- Docker write operations / terminal: enabled per server in Profile (still requires confirmation + audit)
- `OPS_ALLOW_LOCAL_SOCKET`: manage the host's Docker (mount docker.sock, explicit opt-in)
