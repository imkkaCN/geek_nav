[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | **Deutsch** | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Selbst gehostetes Navigationspanel für Server & NAS mit Docker-Verwaltung und Monitoring – deine Browser-Startseite.

> [!IMPORTANT]
> Wird für Open Source vorbereitet; das Repository ist noch nicht öffentlich, Funktionen/Deployment können sich je Version ändern.

🌐 Live-Demo: [nav.imkka.cn](https://nav.imkka.cn) · [Öffentliche Statusseite](https://nav.imkka.cn/status/imkka)

## 😎 Funktionen

- 🍉 Schwarz-weiße UI, hell/dunkel, mobiltauglich
- 🧭 Gruppen + Ordner, Ziehen zum Sortieren, lang drücken zum Bearbeiten
- 🔀 LAN- / WAN-Doppeladressen, Umschalten mit einem Klick
- 🌐 Öffentliche + private Ressourcen, Mehrbenutzer-Isolation
- 🔍 Websuche, Lesezeichen importieren
- 🐳 Docker-Verwaltung: Start/Stopp, Logs, Terminal, Deployment
- 📈 Server- & Service-Monitoring, Alarme, öffentliche Statusseite
- 🤖 Agent mit Rückverbindung oder SSH, Ein-Befehl-Installation
- 🧩 Prompts / Skills / Notizen / Todos
- 🔐 Lokale Anmeldung oder OIDC SSO, 9 UI-Sprachen

## 🖼️ Vorschau

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

## 🐳 Schnell-Deployment

Standardmäßig null Konfiguration: SQLite + eingebautes Redis, kein `.env` nötig; der Admin wird automatisch erzeugt und ins Log geschrieben. Öffne <http://127.0.0.1:2027>.

### Ein-Klick-Installationsskript (empfohlen)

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

### Einzelcontainer (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Authentifizierung

Lokale Anmeldung (E-Mail-Passwort / E-Mail-Code / Google / GitHub / Passkey) oder OIDC SSO (nur mit `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`, Callback `/api/auth/oidc/callback`). Details in der [Deployment-Doku](../deployment.md).

## 🤖 KI-Integration

Drei Wege, wie KI Ihre Inhalte organisiert – wählen Sie einen: **Einfüge-Import** für Chat-KIs (kostenlos, kein Token), **integrierter Assistent** (eigener Modell-Key, Bestätigung vor dem Schreiben) oder **API-Token / Skill** für KI-Tools (Token mit Rechten, API-Doku per Klick kopieren, lokale Skills als Gesamtpaket synchronisieren). Massen-Schreibvorgänge erstellen automatische Snapshots und sind idempotent.

## 📚 Dokumentation

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Danksagung

Form und Funktionen von diesen Open-Source-Projekten inspiriert; der Code ist eine unabhängige Implementierung:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI basiert auf [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Autor: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 Lizenz

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
