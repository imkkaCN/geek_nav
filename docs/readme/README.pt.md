[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | **Português** | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Painel de navegação autoalojado para servidor e NAS, com gestão Docker e monitorização: a sua página inicial.

> [!IMPORTANT]
> Em preparação para código aberto; o repositório ainda não é público e as funções/implantação podem mudar entre versões.

🌐 Demo ao vivo: [nav.imkka.cn](https://nav.imkka.cn) · [Página de status pública](https://nav.imkka.cn/status/imkka)

## 😎 Funcionalidades

- 🍉 UI em preto e branco, claro/escuro, pronta para telemóvel
- 🧭 Grupos + pastas, arrastar para ordenar, toque longo para editar
- 🔀 Endereços LAN / WAN, alternância com um clique
- 🌐 Recursos públicos + privados, isolamento multiutilizador
- 🔍 Pesquisa na web, importa favoritos
- 🐳 Gestão Docker: iniciar/parar, logs, terminal, implantação
- 📈 Monitorização de servidores e serviços, alertas, página de estado pública
- 🤖 Agente com ligação inversa ou SSH, instalação com um comando
- 🧩 Prompts / Skills / Notas / Tarefas
- 🔐 Início local ou OIDC SSO, 9 idiomas de UI

## 🖼️ Pré-visualização

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Implantação rápida

Zero configuração por defeito: SQLite + Redis integrado, sem `.env`; o administrador é gerado automaticamente e impresso no log. Abra <http://127.0.0.1:2027>.

### Script de instalação com um clique (recomendado)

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

### Contentor único (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Autenticação

Início local (palavra-passe / código por e-mail / Google / GitHub / Passkey) ou OIDC SSO (só com `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`, callback `/api/auth/oidc/callback`). Detalhes no [guia de implantação](../deployment.md).

## 📚 Documentação

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Agradecimentos

Forma e funções inspiradas nestes projetos de código aberto; o código é uma implementação independente:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI construída com [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Autor: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 Licença

Por decidir; publicada com o repositório na abertura do código.
