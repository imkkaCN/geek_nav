[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | **Deutsch** | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Selbst gehostetes Navigationspanel für Server & NAS mit Docker-Verwaltung und Monitoring – deine Browser-Startseite.

> [!IMPORTANT]
> Das Projekt wird auf Open Source vorbereitet; das Repository ist noch nicht öffentlich, Funktionen/Deployment können sich je Version ändern.

## 😎 Funktionen

- 🍉 Minimalistische Schwarz-Weiß-UI, Dark/Light/System, mobilfreundlich
- 🧭 Gruppen + Ordner, Drag-and-Drop-Sortierung, Kontextmenüs, langes Drücken zum Bearbeiten
- 🔀 LAN- / WAN-Doppeladressen per Klick umschalten, Link-Statusprüfung
- 🌐 Öffentliche + private Ressourcen mit Multi-User-Isolation; Öffentliches pro Nutzer ausblendbar
- 🔍 Suche führt mit Enter die gewählte Suchmaschine aus; Browser-Lesezeichen-Import
- 🐳 Docker-Verwaltung: Container / Compose Start-Stopp, Logs, Terminal, Deploy
- 📈 Server- & Service-Monitoring: CPU/RAM/Disk/Netzwerk-Kurven, Signalleuchten, Alarmkanäle
- 🤖 Agent mit Reverse-Connect oder SSH, Ein-Befehl-Installation, Fähigkeitsstufen
- 🧩 Prompts / Skills / Notizen / Todos als Karten- und Listenansicht
- 🔐 E-Mail-Code, Google, GitHub und Passkey (Konto automatisch, keine Registrierung)
- 🌍 UI in 9 Sprachen

## 🖼️ Vorschau

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Deployment

Ein-Container-Deployment (Frontend + API auf einem Port); Datenbank und Redis nutzen vorhandene Instanzen (MySQL 5.7+ / Redis, eigene Datenbank und Konto):

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- Die Panel-Domain darf hinter einem CDN liegen; die Agent-Adresse `AGENT_PUBLIC_URL` muss direkt sein, nie über CDN (siehe `.env.example`).
- Schreibzugriff / Terminal standardmäßig aus; bei Bedarf `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` in `.env` aktivieren.
- Lokaler Docker-Socket standardmäßig aus; bei Bedarf `OPS_ALLOW_LOCAL_SOCKET=true`.
- `MASTER_KEY` verschlüsselt Server-Zugangsdaten – getrennt von DB-Backups aufbewahren.

## 🎨 Site-Anpassung

Admins ändern Titel, Untertitel, Icon, Favicon (Upload möglich), Footer, Registrierungsnummern, Kontakt und Hitokoto-Schalter/API unter Profil → Admin → Site-Einstellungen. Der GeekNav-Repository- und Autoren-Credit ganz unten im Footer kann vorerst nicht entfernt oder geändert werden.

## 🧱 Projektstruktur

- `apps/web-react` — React + TypeScript + Tailwind + Drei-Schichten-UI shadcn/Animate/Cult
- `apps/api` — NestJS + TypeORM (MySQL) + Redis; Agent Reverse-Connect (Python / Go-Static-Binary)

## 🏖️ Community & Autor

Autor：**imkkaCN** · [Repository](https://github.com/imkkaCN/geek_nav) · [Autoren-Homepage](https://hexkk.com)

## ❤️ Dank

Die Navigationsform ist von selbst gehosteten Panels wie [Sun-Panel](https://github.com/hslr-s/sun-panel) inspiriert.

## 📄 Lizenz

Noch offen; wird bei der Open-Source-Veröffentlichung mit dem Repository bekannt gegeben.
