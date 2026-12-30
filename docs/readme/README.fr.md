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

Navigation auto-hébergée où l'IA gère votre collection (favoris / prompts / Skills / tâches / base de connaissances), avec supervision des serveurs et de Docker.

🌐 Démo en ligne : [nav.imkka.cn](https://nav.imkka.cn) · [Page de statut publique](https://nav.imkka.cn/status/imkka)

## 😎 Fonctionnalités

- 🤖 **L'IA gère votre collection** : trois façons, choisissez-en une — import par collage (IA de chat, gratuit, sans jeton), assistant intégré (votre propre clé de modèle, chat sur le site), jeton + Skill (Muse / Trae et autres outils IA lisent et écrivent directement)
- 🛟 **Erreur d'organisation ? Restaurez** : instantané automatique avant toute écriture en lot, restauration en un clic ; import idempotent, réessayer ne duplique rien ; le jeton ne touche que les cinq collections, jamais le serveur
- 🧩 **Cinq collections sur un site** : favoris / prompts / Skills / tâches / base de connaissances, détail au clic, recherche commune
- 📦 **Skills en paquets complets** : import GitHub avec le code de scripts inclus, lecture du code dans l'arborescence, vérification des mises à jour et des différences, synchronisation des Skills locaux en un clic
- 🧭 Groupes + dossiers multi-niveaux, vue grille/dossier, glisser pour trier, import massif des favoris du navigateur
- 🐳 Supervision serveurs et Docker : état, logs, terminal, alertes, page de statut publique ; agent en connexion inverse, installation en une commande
- 🔐 Isolation multi-utilisateur, connexion locale / Google / GitHub / Passkey / OIDC SSO
- 🍉 UI minimaliste noir et blanc, clair/sombre, mobile, 9 langues
- 🫧 **UI en verre liquide** : verre réfractif + fonds animés (aurore / pixels rétro / rayons / vagues / montagnes / couleur unie / votre image), verre désactivable pour économiser l'énergie ; préréglages Navigation seule / Navigation + contenu / Complet et guide de première visite
- ⏰ **Rien n'est oublié** : rappels d'échéance des tâches (délai configurable, envoi unique via les canaux d'alerte) ; les moniteurs affichent les jours restants du certificat SSL, vérifié une fois par jour avec alerte d'expiration
- 📱 **PWA installable** : « Installer l'app » dans les réglages, ajout à l'écran d'accueil en plein écran
- 🛠️ **Administration découpée** : Site / Connexion / Courriel / Utilisateurs / Audit ; OIDC, Google/GitHub, envoi de courriel et inscription ouverte se règlent dans l'admin et s'appliquent à l'enregistrement, sans variables d'environnement
- 🚀 Déploiement en une commande, zéro configuration : SQLite + Redis intégré, un seul conteneur

## 🖼️ Aperçu

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| Intégration IA | Code complet d'une Skill |
| --- | --- |
| ![Intégration IA](../assets/ai-dialog.png) | ![Arborescence d'une Skill](../assets/skill-files.png) |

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

Barre supérieure « AI 接入 » → jetons API : créez un jeton (cochez les collections accessibles parmi base de connaissances / favoris / prompts / Skills / tâches, durée 7/30/60/90 jours, personnalisée ou sans expiration ; le serveur n'est jamais exposé). Trois façons de laisser l'IA organiser votre contenu, choisissez-en une :

1. **Import par collage (IA de chat)** : pour les IA qui ne peuvent pas installer de Skill. Copiez le texte guide, laissez-la organiser, collez le résultat et confirmez l'aperçu avant écriture. Gratuit, sans jeton. Ou l'**assistant intégré** : votre propre clé de modèle, chat dans le site, carte de confirmation avant écriture.
2. **Copie de la doc API en un clic** : documentation complète + instructions ; collez-la dans un outil IA, donnez-lui le jeton et il peut appeler directement. Juste après création, vous pouvez copier la version avec le vrai jeton inclus.
3. **Installer la Skill** : téléchargez [`skills/geeknav`](../../skills/geeknav) (ou le zip depuis la zone des jetons), placez-la dans le dossier skills de votre outil, définissez `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN`. Donnez-lui liens, tâches ou documents en disant « range ça dans nav » : elle classe, déduplique et écrit en lot dans les cinq collections. Vos Skills locaux se synchronisent en paquets complets via `scripts/geeknav.py sync-skills` (SKILL.md + scripts et autres sources) ; la page de détail montre le code dans l'arborescence et exporte le zip.

Avant chaque écriture en lot, un instantané automatique est enregistré : si l'organisation dérape, restaurez en un clic. L'import est idempotent, réessayer ne crée pas de doublons.

Exemples d'usage dans le [guide d'intégration IA](../ai-guide.md) (en chinois) ; détail de l'API dans [Personal Content API](../knowledge-base-api.en.md) (en anglais).

## 🗺️ Feuille de route (prévu)

Fonctionnalités prévues après la v0.5.0, **sans dates ni ordre promis**. Détails dans [ROADMAP.md](../../ROADMAP.md) (en chinois) : aperçu de confirmation avant réorganisation par IA, extension navigateur en un clic, MCP distant, recherche sémantique et questions-réponses, détection de liens morts, suggestions de fusion de doublons, résumé quotidien, importeurs Raindrop/Notion/Obsidian et historique des opérations IA.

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
