[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | **Español** | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Panel de navegación autoalojado para servidor y NAS, con gestión Docker y monitorización: tu página de inicio.

> [!IMPORTANT]
> En preparación para código abierto; el repositorio aún no es público y las funciones/despliegue pueden cambiar entre versiones.

🌐 Demo en vivo: [nav.imkka.cn](https://nav.imkka.cn) · [Página de estado pública](https://nav.imkka.cn/status/imkka)

## 😎 Características

- 🍉 UI en blanco y negro, claro/oscuro, apta para móvil
- 🧭 Grupos + carpetas, arrastrar para ordenar, pulsación larga para editar
- 🔀 Direcciones LAN / WAN, cambio con un clic
- 🌐 Recursos públicos + privados, aislamiento multiusuario
- 🔍 Busca en la web, importa marcadores
- 🐳 Gestión Docker: iniciar/detener, logs, terminal, despliegue
- 📈 Monitorización de servidores y servicios, alertas, página de estado pública
- 🤖 Agente con conexión inversa o SSH, instalación con un comando
- 🧩 Prompts / Skills / Notas / Tareas
- 🔐 Inicio local u OIDC SSO, 9 idiomas de UI

## 🖼️ Vista previa

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Despliegue rápido

Cero configuración por defecto: SQLite + Redis integrado, sin `.env`; el administrador se genera automáticamente y se imprime en el log. Abre <http://127.0.0.1:2027>.

### Script de instalación con un clic (recomendado)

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

### Contenedor único (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Autenticación

Inicio local (contraseña / código por correo / Google / GitHub / Passkey) u OIDC SSO (solo con `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`, callback `/api/auth/oidc/callback`). Detalles en la [guía de despliegue](../deployment.md).

## 📚 Documentación

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Agradecimientos

Forma y funciones inspiradas en estos proyectos de código abierto; el código es una implementación independiente:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI construida con [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Autor: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 Licencia

Por decidir; se publicará con el repositorio al abrir el código.
