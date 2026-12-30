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

Selbst gehostete Navigation, bei der KI deine Sammlung verwaltet (Lesezeichen / Prompts / Skills / Todos / Wissensbasis) – inklusive Server- und Docker-Monitoring.

🌐 Live-Demo: [nav.imkka.cn](https://nav.imkka.cn) · [Öffentliche Statusseite](https://nav.imkka.cn/status/imkka)

## 😎 Funktionen

- 🤖 **KI verwaltet deine Sammlung**: drei Wege, wähle einen – Einfüge-Import (Chat-KI, kostenlos, kein Token), integrierter Assistent (eigener Modell-Key, Chat auf der Seite), Token + Skill (Muse / Trae und andere KI-Tools lesen und schreiben direkt)
- 🛟 **Falsch sortiert? Wiederherstellen**: automatischer Snapshot vor Massen-Schreibvorgängen, Wiederherstellung mit einem Klick; idempotenter Import, Wiederholen erzeugt keine Duplikate; das Token erreicht nur die fünf Sammlungen, nie den Server
- 🧩 **Fünf Sammlungen auf einer Seite**: Lesezeichen / Prompts / Skills / Todos / Wissensbasis, Detailansicht, gemeinsame Suche
- 📦 **Skills als Gesamtpaket**: GitHub-Import inklusive scripts-Quellcode, Code im Dateibaum lesen, Updates und Unterschiede prüfen, lokal installierte Skills mit einem Klick synchronisieren
- 🧭 Gruppen + mehrstufige Ordner, Raster-/Ordneransicht, Ziehen zum Sortieren, Browser-Lesezeichen massenhaft importieren
- 🐳 Server- und Docker-Monitoring: Status, Logs, Terminal, Alarme, öffentliche Statusseite; Agent mit Rückverbindung, Ein-Befehl-Installation
- 🔐 Mehrbenutzer-Isolation, lokale Anmeldung / Google / GitHub / Passkey / OIDC SSO
- 🍉 Minimalistische Schwarz-Weiß-UI, hell/dunkel, mobil, 9 Sprachen
- 🫧 **Liquid-Glass-UI**: brechendes Glas + animierte Hintergrundbilder (Aurora / Retro-Pixel / Strahlen / Wellen / Berge / Vollfarbe / eigenes Bild), Glas zum Stromsparen abschaltbar; Modi Nur Navigation / Navigation + Inhalte / Voll sowie Erststart-Tour
- ⏰ **Nichts geht unter**: Fälligkeits-Erinnerungen für Aufgaben (Vorlauf einstellbar, einmalig über Alarmkanäle); Service-Monitore zeigen die Restlaufzeit des SSL-Zertifikats, einmal täglich geprüft mit Ablaufwarnung
- 📱 **Installierbare PWA**: „App installieren“ in den Einstellungen, zum Startbildschirm hinzufügen und im Vollbild nutzen
- 🛠️ **Aufgeteilte Admin-Bereiche**: Website / Anmeldung / E-Mail / Benutzer / Audit; OIDC, Google/GitHub, Mailversand und offene Registrierung im Admin einstellen, wirkt sofort beim Speichern — keine Umgebungsvariablen
- 🚀 Deployment mit einem Befehl, null Konfiguration: SQLite + eingebautes Redis, ein Container

## 🖼️ Vorschau

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| KI-Integration | Skill-Quellcode als Gesamtpaket |
| --- | --- |
| ![KI-Integration](../assets/ai-dialog.png) | ![Skill-Dateibaum](../assets/skill-files.png) |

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

Oben in der Leiste „AI 接入“ → API-Token: Erstelle ein Token (hake an, welche der fünf Sammlungen es erreichen darf – Wissensbasis / Lesezeichen / Prompts / Skills / Todos –, Laufzeit 7/30/60/90 Tage, benutzerdefiniert oder unbegrenzt; der Server bleibt immer außen vor). Drei Wege, wie KI deine Inhalte organisiert – wähle einen:

1. **Einfüge-Import (Chat-KI)**: für KIs ohne Skill-Installation. Anleitungstext kopieren, sortieren lassen, Ergebnis zurück einfügen und Vorschau vor dem Schreiben bestätigen. Kostenlos, kein Token. Oder der **integrierte Assistent**: eigener Modell-Key, Chat direkt auf der Seite, Bestätigungskarte vor dem Schreiben.
2. **API-Doku per Klick kopieren**: komplette Dokumentation + Anleitung; in ein KI-Tool einfügen, Token geben, schon kann es direkt aufrufen. Direkt nach dem Erstellen lässt sich die Version mit echtem Token kopieren.
3. **Skill installieren**: [`skills/geeknav`](../../skills/geeknav) herunterladen (oder zip aus dem Token-Bereich), ins skills-Verzeichnis deines Tools legen, `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN` setzen. Links, Todos oder Dokumente geben und „sortier das in nav ein“ sagen: Es klassifiziert, dedupliziert und schreibt massenhaft in die fünf Sammlungen. Lokal installierte Skills synchronisierst du als Gesamtpaket mit `scripts/geeknav.py sync-skills` (SKILL.md + scripts und weiterer Quellcode); die Detailseite zeigt den Code im Dateibaum und exportiert das zip.

Vor jedem Massen-Schreibvorgang wird automatisch ein Snapshot gespeichert: Geht die Sortierung schief, stellst du mit einem Klick wieder her. Der Import ist idempotent, Wiederholen erzeugt keine Duplikate.

Beispiele im [KI-Integrations-Guide](../ai-guide.md) (Chinesisch), API-Details in der [Personal Content API](../knowledge-base-api.en.md) (Englisch).

## 🗺️ Roadmap (geplant)

Nach v0.5.0 geplante Funktionen, **ohne zugesagte Termine oder Reihenfolge**. Details in [ROADMAP.md](../../ROADMAP.md) (Chinesisch): Vorschau und Bestätigung vor KI-Umorganisation, Browser-Erweiterung zum Speichern mit einem Klick, Remote-MCP, semantische Suche/Fragen, Erkennung toter Links, Vorschläge zum Zusammenführen von Duplikaten, tägliche Zusammenfassung, Importe aus Raindrop/Notion/Obsidian und KI-Aktionsverlauf.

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
