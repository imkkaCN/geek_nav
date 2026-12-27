[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | **Français** | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Panneau de navigation auto-hébergé pour serveurs et NAS, avec gestion Docker et supervision : votre page d'accueil.

> [!IMPORTANT]
> Le projet se prépare à l'open source ; le dépôt n'est pas encore public et les fonctions/le déploiement peuvent changer selon les versions.

## 😎 Fonctionnalités

- 🍉 Interface noir et blanc minimaliste, thème sombre/clair/système, mobile
- 🧭 Groupes + dossiers, glisser pour trier, menus contextuels, appui long pour éditer
- 🔀 Adresses LAN / WAN basculables en un clic, état des liens
- 🌐 Ressources publiques + privées isolées par utilisateur ; le public peut être masqué par utilisateur
- 🔍 La recherche lance le moteur choisi avec Entrée ; import des favoris du navigateur
- 🐳 Gestion Docker : conteneurs / Compose, journaux, terminal, déploiement
- 📈 Supervision serveurs et services : courbes CPU/mémoire/disque/réseau, voyants, canaux d'alerte
- 🤖 Agent en connexion inverse ou SSH, installation en une commande, niveaux de capacité
- 🧩 Prompts / Skills / Notes / Tâches en cartes et en liste
- 🔐 Code e-mail, Google, GitHub et Passkey (compte créé automatiquement)
- 🌍 Interface en 9 langues

## 🖼️ Captures d'écran

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Déploiement

Déploiement en un seul conteneur (frontend + API sur un port) ; base de données et Redis utilisent vos instances existantes (MySQL 5.7+ / Redis, base et compte dédiés) :

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- Le domaine du panneau peut passer par un CDN ; l'adresse de l'agent `AGENT_PUBLIC_URL` doit être directe, jamais via CDN (voir `.env.example`).
- Écriture / terminal désactivés par défaut ; activez `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` dans `.env` au besoin.
- Socket Docker local désactivé par défaut ; `OPS_ALLOW_LOCAL_SOCKET=true` si nécessaire.
- `MASTER_KEY` chiffre les identifiants des serveurs : conservez-la séparément des sauvegardes.

## 🎨 Personnalisation du site

L'admin peut modifier titre, sous-titre, icône, favicon (envoi possible), pied de page, numéros d'enregistrement, contact et l'option/API hitokoto dans Profil → Admin → Paramètres du site. Le crédit du dépôt GeekNav et de la page de l'auteur en bas du pied ne peut pas être supprimé ni modifié pour l'instant.

## 🧱 Structure du projet

- `apps/web-react` — React + TypeScript + Tailwind + UI trois couches shadcn/Animate/Cult
- `apps/api` — NestJS + TypeORM (MySQL) + Redis ; agent en connexion inverse (Python / binaire statique Go)

## 🏖️ Communauté et auteur

Auteur：**imkkaCN** · [Dépôt](https://github.com/imkkaCN/geek_nav) · [Page de l'auteur](https://hexkk.com)

## ❤️ Remerciements

La forme de navigation s'inspire de panneaux auto-hébergés comme [Sun-Panel](https://github.com/hslr-s/sun-panel).

## 📄 Licence

À déterminer ; elle sera publiée avec le dépôt lors de l'ouverture du code.
