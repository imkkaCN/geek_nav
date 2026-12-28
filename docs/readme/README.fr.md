[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | **Français** | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Panneau de navigation auto-hébergé pour serveur et NAS, avec gestion Docker et supervision : votre page d’accueil.

> [!IMPORTANT]
> En préparation pour l’open source ; le dépôt n’est pas encore public et les fonctions/déploiement peuvent changer selon les versions.

🌐 Démo en ligne : [nav.imkka.cn](https://nav.imkka.cn) · [Page de statut publique](https://nav.imkka.cn/status/imkka)

## 😎 Fonctionnalités

- 🍉 UI noir et blanc, clair/sombre, adaptée au mobile
- 🧭 Groupes + dossiers, glisser pour trier, appui long pour éditer
- 🔀 Adresses LAN / WAN, bascule en un clic
- 🌐 Ressources publiques + privées, isolation multi-utilisateur
- 🔍 Recherche web, import des favoris
- 🐳 Gestion Docker : démarrer/arrêter, logs, terminal, déploiement
- 📈 Supervision serveurs et services, alertes, page de statut publique
- 🤖 Agent en connexion inverse ou SSH, installation en une commande
- 🧩 Prompts / Skills / Notes / Tâches
- 🔐 Connexion locale ou OIDC SSO, 9 langues d’UI

## 🖼️ Aperçu

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

## 🐳 Déploiement rapide

Zéro configuration par défaut : SQLite + Redis intégré, sans `.env` ; l’admin est généré automatiquement et affiché dans les logs. Ouvrez <http://127.0.0.1:2027>.

### Script d’installation en un clic (recommandé)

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

### Conteneur unique (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Authentification

Connexion locale (mot de passe / code e-mail / Google / GitHub / Passkey) ou OIDC SSO (uniquement avec `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`, callback `/api/auth/oidc/callback`). Détails dans le [guide de déploiement](../deployment.md).

## 🤖 Intégration IA

Trois façons de laisser l'IA organiser votre contenu, choisissez-en une : **import par collage** pour les IA de chat (gratuit, sans jeton), **assistant intégré** (votre propre clé de modèle, confirmation avant écriture) ou **jeton API / Skill** pour les outils IA (jetons à périmètre, copie de la doc API en un clic, synchronisation des Skills locaux en paquets complets). Les écritures en lot créent des instantanés automatiques et sont idempotentes.

## 📚 Documentation

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Remerciements

Forme et fonctions inspirées de ces projets open source ; le code est une implémentation indépendante :

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI construite avec [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Auteur: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 Licence

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
