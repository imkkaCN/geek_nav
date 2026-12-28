# Deployment

中文：[deployment.md](deployment.md)

Prerequisites: Docker + Docker Compose and a free port (default `2027`). Zero configuration by default: SQLite + built-in Redis, no `.env` required; the admin is auto-generated (`admin@example.com` + random password) and printed to the log when unset. Data lives in the `geeknav-data` volume at `/data` (database, uploads, generated secrets).

## Option 1: One-click install script (recommended)

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

- Interactive mode asks only for the admin email and password; other secrets are generated into `.env` (mode `600`)
- Non-interactive: `ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='change-me-please' APP_PORT=2027 sh install.sh`
- Installs into `./geeknav` (`INSTALL_DIR=/opt/geeknav` to change); re-running upgrades in place
- Then open <http://127.0.0.1:2027>

## Option 2: Docker Compose

```yaml
name: geeknav
services:
  geeknav:
    image: ghcr.io/imkkacn/geek_nav:latest
    container_name: geeknav
    restart: unless-stopped
    env_file:
      - path: .env
        required: false
    environment:
      ADMIN_EMAIL: ${ADMIN_EMAIL:-}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD:-}
    ports: ["${APP_PORT:-2027}:2027"]
    volumes: [geeknav-data:/data]
volumes:
  geeknav-data:
```

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
docker compose logs geeknav | grep admin
```

## Option 3: Single container (docker run)

Redis is embedded in the image; no extra container needed:

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
docker logs geeknav | grep admin
```

## Configuration

Everything is optional. Set values in an optional `.env`, compose `environment:`, or `docker run -e`.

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
| `REDIS_HOST` | `127.0.0.1` (embedded Redis) | Redis host (without `REDIS_URL`) |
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
| `HTTPS_PROXY` | unset | Outbound proxy: OAuth fallback alias; Skill import from GitHub also uses it (GitHub hosts only). Set it when direct GitHub access is unreliable, e.g. `http://user:pass@192.168.1.1:7893` |
| `GITHUB_TOKEN` | unset | Optional. Sent on GitHub API calls during Skill import, raising the rate limit from 60/hr to 5000/hr; without it, rate-limited imports fall back to whole-repo download |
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

> With `DB_TYPE=mysql`, missing any of `DB_HOST/DB_USER/DB_PASSWORD/DB_NAME` fails startup; see `docker compose logs geeknav`. Never enable `DB_SYNCHRONIZE` in production.

## Authentication

- Local sign-in by default: email password / email code (SMTP or Resend) / Google / GitHub / Passkey, account auto-created on first sign-in
- The admin is created on first start only; restarts and later `.env` changes never overwrite the password
- OIDC SSO (e.g. Logto): enabled only when `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI` are all set; sign-in then redirects straight to the IdP. Callback: `https://your-domain/api/auth/oidc/callback` — register it in the IdP

## MySQL / Redis

> [!WARNING]
> Switching database type does not migrate data: MySQL starts empty (re-seeded), SQLite data stays in the volume. Back up first.

Bundled MySQL: set `DB_TYPE=mysql`, `DB_HOST=mysql`, `DB_PORT=3306`, `DB_USER=geeknav`, `DB_PASSWORD=<strong password>`, `DB_NAME=geeknav`, `DB_MIGRATIONS_RUN=true` in `.env`, add this fragment under `services:` in `compose.yml` and `geeknav-mysql:` under `volumes:`:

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

External MySQL (5.7+ / 8.0): create a dedicated database and user; same `DB_*` vars, with `DB_HOST` reachable from the container (not `127.0.0.1` — that is the container itself).

External Redis: set `REDIS_URL=redis://:password@redis.example.com:6379/0` in `.env`; the embedded Redis is then disabled automatically.

```bash
docker compose up -d
```

## Backup / Upgrade

Back up the `geeknav-data` volume plus `.env` (store `MASTER_KEY` separately from backups); bundled MySQL also needs the `geeknav-mysql` volume.

```bash
# Backup
docker compose stop app
docker run --rm -v geeknav-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/geeknav-data-$(date +%F).tar.gz -C /data .
docker compose start app

# Restore into an empty volume
docker volume create geeknav-data
docker run --rm -v geeknav-data:/data -v "$PWD":/backup alpine \
  tar xzf /backup/geeknav-data-YYYY-MM-DD.tar.gz -C /data

# Upgrade (either)
sh install.sh
docker compose pull && docker compose up -d
```

## Reverse Proxy

- The panel domain may sit behind a CDN/proxy; for HTTPS set `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `CORS_ORIGINS=https://your-domain`
- `AGENT_PUBLIC_URL` must be direct, never via CDN; use `wss://` with a valid certificate in public; never a LAN IP (use `AGENT_LAN_URL` for LAN, admin-only)

## Security Gates (all off by default)

- `OPS_WRITE_ENABLED`: container/Compose write operations (still confirmed + audited)
- `OPS_TERMINAL_ENABLED`: container terminal
- `OPS_ALLOW_LOCAL_SOCKET`: manage the host's own Docker (mount docker.sock into the app container)
- Add managed servers in the profile center: one-command Agent install, or SSH; monitoring on by default, Docker read/write/terminal off
