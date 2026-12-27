# GeekNav Deployment Guide

Zero configuration by default: SQLite + built-in Redis, no `.env` required. The admin account and secrets are auto-generated on first start. Copy the compose file and run it as-is; change only what you need (full parameter table below). Chinese version: [deployment.md](deployment.md).

## Option 1: One-click install script (recommended)

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

Interactive mode asks only for the admin email and password; everything else is generated. Non-interactive:

```bash
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=change-me-please APP_PORT=2027 sh install.sh
```

Installs into `./geeknav` by default (`INSTALL_DIR=/opt/geeknav` to change; the current directory if it already contains `compose.yml`). Re-running upgrades in place, keeping `.env`, secrets and data. Then open <http://127.0.0.1:2027>.

## Option 2: Docker Compose

Copy this `compose.yml` as-is — no edits and no `.env` needed. The admin account is auto-generated (`admin@example.com` + random password printed once in `docker compose logs app`; **change the password right after first sign-in**). To set your own admin, write `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `environment:` or in an optional `.env`.

```yaml
name: geeknav
services:
  app:
    image: ghcr.io/imkkacn/geek_nav:latest
    restart: unless-stopped
    env_file:
      - path: .env
        required: false
    environment:
      ADMIN_EMAIL: ${ADMIN_EMAIL:-}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD:-}
      REDIS_HOST: ${REDIS_HOST:-redis}
    ports: ["${APP_PORT:-2027}:2027"]
    volumes: [geeknav-data:/data]
    depends_on: [redis]
  redis:
    image: redis:7-alpine
    restart: unless-stopped
    volumes: [geeknav-redis:/data]
volumes:
  geeknav-data:
  geeknav-redis:
```

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
curl http://127.0.0.1:2027/api/health
docker compose logs app | grep -A0 admin   # generated admin email/password
# Optional: set your own admin (or put them in an optional .env)
# ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=change-me-please docker compose up -d
```

## Option 3: Single container with docker run

Redis is embedded in the image; no `.env` and no admin settings required:

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
curl http://127.0.0.1:2027/api/health
docker logs geeknav | grep admin
# Optional: set your own admin with -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD=change-me-please
```

`MASTER_KEY` / `EMAIL_CODE_SECRET` are generated and persisted in the data volume (`/data/.master-key`, etc.) when unset; if you set them yourself, keep and reuse the same values.

## Configuration parameters (all env vars)

Everything is optional. Set values in an optional `.env`, in compose `environment:`, or with `docker run -e`.

### Basics and admin

| Variable | Default | Purpose |
|---|---|---|
| `APP_PORT` | `2027` | Host port (compose maps it to container `2027`); with `docker run` use `-p <APP_PORT>:2027` |
| `PORT` | `2027` | Container listen port; change the compose mapping too if you change this |
| `TZ` | `Asia/Shanghai` | Timezone |
| `ADMIN_EMAIL` | generated `admin@example.com` | Admin email (must be email format); created on first start of an empty database |
| `ADMIN_PASSWORD` | generated, printed to log | Admin password, at least 8 chars; first start only, restarts never overwrite. **Change it after going live** |
| `DATA_DIR` | `/data` | Data directory (SQLite file, uploads, generated secret files; persist with a volume) |
| `UPLOAD_DIR` | `/data/uploads` | Uploaded images directory |
| `PUBLIC_DIR` | `/app/public` | Frontend static files directory |
| `SEED_MODE` | `prod` | Default sites seed: `prod`/`staging` seeds once on empty DB, `off` never |
| `INSTALL_DIR` | `./geeknav` | `install.sh` only: install directory |
| `GEEKNAV_SKIP_PULL` | unset | `install.sh` only: `1` skips image pull, uses local image |

### Database

| Variable | Default | Purpose |
|---|---|---|
| `DB_TYPE` | `sqlite` | `sqlite` zero-config; `mysql` needs the MySQL vars below. Unset with `DB_HOST` set means MySQL (legacy compat) |
| `DB_PATH` | `/data/geeknav.db` | SQLite file path (sqlite only) |
| `SQLITE_PATH` | unset | Alias of `DB_PATH` |
| `DB_HOST` | unset | MySQL host (required for mysql; `mysql` for the bundled fragment) |
| `DB_PORT` | `3306` | MySQL port |
| `DB_USER` | unset | MySQL user (required for mysql) |
| `DB_PASSWORD` | unset | MySQL password (required for mysql) |
| `DB_NAME` | unset | MySQL database (required for mysql) |
| `DB_MIGRATIONS_RUN` | unset | Set `true` for MySQL: run migrations on start |
| `DB_SYNCHRONIZE` | `false` | TypeORM auto-sync schema; never in production |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | `false` | Set `true` for external MySQL 8 `caching_sha2_password` without TLS |

### Redis

| Variable | Default | Purpose |
|---|---|---|
| `REDIS_URL` | unset (built-in) | External Redis, e.g. `redis://:password@host:6379/0`, `rediss://...` for TLS |
| `REDIS_HOST` | `redis` in compose, `127.0.0.1` single container | Redis host (without `REDIS_URL`) |
| `REDIS_PORT` | `6379` | Redis port |
| `REDIS_DB` | `0` | Redis database index (isolation when sharing) |
| `REDIS_PASSWORD` | unset | Redis password (without `REDIS_URL`) |
| `REDIS_PREFIX` | unset | Redis key prefix (isolation when sharing) |
| `REDIS_EMBEDDED` | `true` | Embedded Redis in single container; `false` disables it |
| `DISABLE_REDIS` | `false` | `true` disables Redis entirely, memory fallback (testing only) |

### Secrets and security

| Variable | Default | Purpose |
|---|---|---|
| `MASTER_KEY` | generated to `/data/.master-key` | Credential encryption key, 32-byte base64 (`openssl rand -base64 32`); changing it makes stored credentials undecryptable |
| `EMAIL_CODE_SECRET` | generated to `/data/.email-code-secret` | Email-code hashing secret |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS proxy/CDN |
| `TRUST_PROXY` | unset | Set `1` (or `true`) behind a proxy/CDN for real client IPs |
| `CORS_ORIGINS` | local dev origins | Allowed CORS origins, comma-separated; same-origin deploys can ignore, HTTPS domain: `https://your-domain` |

### Sign-in and mail (optional, auto-disabled when unset)

| Variable | Default | Purpose |
|---|---|---|
| `SMTP_HOST` | unset | SMTP host for email codes (preferred over Resend) |
| `SMTP_PORT` | `587` | SMTP port (587 STARTTLS / 465 implicit TLS) |
| `SMTP_USER` | unset | SMTP username |
| `SMTP_PASSWORD` | unset | SMTP password |
| `SMTP_SECURE` | auto `true` on port 465 | Implicit TLS switch |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | Set `false` for self-signed SMTP certificates |
| `RESEND_API_KEY` | unset | Resend API key (when no SMTP) |
| `MAIL_FROM` | unset | Sender, e.g. `GeekNav <noreply@example.com>` (required for SMTP/Resend) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | unset | Google OAuth credentials |
| `GOOGLE_CALLBACK_URL` | unset | `https://your-domain/api/auth/google/callback` |
| `GOOGLE_SUCCESS_REDIRECT` | `/` | Redirect path after Google sign-in |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | unset | GitHub OAuth credentials |
| `GITHUB_CALLBACK_URL` | unset | `https://your-domain/api/auth/github/callback` |
| `GITHUB_SUCCESS_REDIRECT` | `/` | Redirect path after GitHub sign-in |
| `OIDC_ISSUER` | unset | OIDC SSO issuer (e.g. Logto `https://auth.example.com/oidc`); enabled only when the next three are also set, otherwise local sign-in |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | unset | OIDC client credentials |
| `OIDC_REDIRECT_URI` | unset | `https://your-domain/api/auth/oidc/callback` |
| `OIDC_SUCCESS_REDIRECT` | `/` | Redirect path after OIDC sign-in |
| `OIDC_ACCOUNT_GITHUB_CONNECTOR_ID` | unset | Bind-only GitHub connector ID in the IdP account center (GitHub OAuth Apps allow one callback, so sign-in and binding need separate connectors) |
| `OAUTH_PROXY_URL` | unset | Outbound proxy for Google/GitHub, `http://user:pass@host:port` |
| `HTTPS_PROXY` | unset | Fallback alias of `OAUTH_PROXY_URL` |
| `PASSKEY_RP_ID` | derived from request host | Passkey relying-party domain; changing domain requires re-binding |
| `PASSKEY_ORIGIN` | derived from request | Passkey origin, e.g. `https://your-domain` |
| `PASSKEY_RP_NAME` | `GeekNav` | Passkey display name |

### Docker management / Agent / Monitoring

| Variable | Default | Purpose |
|---|---|---|
| `OPS_WRITE_ENABLED` | `false` | Allow container/Compose write operations (still confirmed + audited) |
| `OPS_TERMINAL_ENABLED` | `false` | Allow container terminal |
| `OPS_ALLOW_LOCAL_SOCKET` | `false` | Manage the host's own Docker (also mount docker.sock into app) |
| `OPS_DOCKER_SOCKET` | `/var/run/docker.sock` | Local Docker socket path |
| `OPS_DOCKER_MOCK` | `false` | Mock Docker data, development/screenshots only |
| `OPS_CONNECT_TIMEOUT_MS` | `8000` | SSH/Docker connect timeout (ms) |
| `OPS_REQUEST_TIMEOUT_MS` | `15000` | SSH/Docker request timeout (ms) |
| `OPS_DEPLOY_TIMEOUT_MS` | `180000` | Compose deploy timeout (ms) |
| `AGENT_PUBLIC_URL` | unset | Agent reverse-connection address `ws(s)://direct-domain:port`, must be direct, never via CDN |
| `AGENT_LAN_URL` | unset | Agent LAN address, admin-only |
| `AGENT_SCRIPT_PATH` | `/app/agent` in image | Agent install script path override |
| `AGENT_BIN_DIR` | `/app/agent-bin` in image | Agent binary directory override |
| `MONITOR_RETENTION_DISABLED` | `false` | `true` disables monitor retention/downsampling job |
| `MONITOR_RETENTION_INTERVAL_MS` | `600000` | Monitor retention job interval (ms) |
| `NEZHA_CHECKER_DISABLED` | `false` | `true` disables the service monitor checker |

With `DB_TYPE=mysql`, missing any of `DB_HOST/DB_USER/DB_PASSWORD/DB_NAME` fails startup with a clear error; see `docker compose logs app`.

## Optional: MySQL

Switching database type does not migrate existing data; back up first.

Bundled MySQL: set in `.env` (or `environment:`) `DB_TYPE=mysql`, `DB_HOST=mysql`, `DB_PORT=3306`, `DB_USER=geeknav`, `DB_PASSWORD=<strong password>`, `DB_NAME=geeknav`, `DB_MIGRATIONS_RUN=true`, then add this fragment under `services:` in `compose.yml` and `geeknav-mysql:` under `volumes:`:

```yaml
  mysql:
    image: mysql:8.0
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: ${DB_NAME:-geeknav}
      MYSQL_USER: ${DB_USER:-geeknav}
      MYSQL_PASSWORD: ${DB_PASSWORD:?set DB_PASSWORD in .env}
      MYSQL_RANDOM_ROOT_PASSWORD: "yes"
    command: ["--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--default-authentication-plugin=mysql_native_password"]
    volumes: [geeknav-mysql:/var/lib/mysql]
```

External MySQL (5.7+ / 8.0): create a dedicated database and user, set the same `DB_*` vars with `DB_HOST` pointing at your server (not `127.0.0.1` — that is the container itself), then `docker compose up -d`.

## Optional: external Redis

Set `REDIS_URL=redis://:password@redis.example.com:6379/0` in `.env` or `environment:`. With Compose you may then delete the `redis` service, `depends_on: [redis]` and the `geeknav-redis` volume. With `docker run`, add `-e REDIS_URL=...` and the embedded Redis will not start.

## Admin and sign-in

- The admin is created on first start from `ADMIN_EMAIL` / `ADMIN_PASSWORD`, or auto-generated when unset. Restarts and later `.env` changes never overwrite the existing password.
- Email code, Google, GitHub and Passkey are optional; first sign-in auto-creates the account, no sign-up step.

## Backup and upgrade

Back up the `geeknav-data` volume (SQLite + uploads + generated secrets) and your `.env` if you have one. Upgrade by re-running `install.sh`, or `docker compose pull && docker compose up -d`, or pull and recreate the single container reusing the volume.

## Reverse proxy and Docker management gates

- The panel domain may sit behind a CDN/proxy; set `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `CORS_ORIGINS=https://your-domain` for HTTPS.
- **The agent address `AGENT_PUBLIC_URL` must be direct**, never via CDN.
- Write operations, terminal and local-socket management are off by default (`OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` / `OPS_ALLOW_LOCAL_SOCKET`).
