[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | **Español** | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Navegación autoalojada donde la IA gestiona tu colección (marcadores / prompts / Skills / tareas / base de conocimiento), con monitorización de servidores y Docker.

🌐 Demo en vivo: [nav.imkka.cn](https://nav.imkka.cn) · [Página de estado pública](https://nav.imkka.cn/status/imkka)

## 😎 Características

- 🤖 **La IA gestiona tu colección**: tres formas, elige una: importación por pegado (IA de chat, gratis y sin token), asistente integrado (tu propia clave de modelo, chat en el sitio) o token + Skill (herramientas como Muse / Trae leen y escriben directamente)
- 🛟 **Si se organiza mal, se restaura**: instantánea automática antes de escribir en lote y restauración con un clic; importación idempotente, reintentar no duplica; el token solo toca las cinco colecciones, nunca el servidor
- 🧩 **Cinco colecciones en un sitio**: marcadores / prompts / Skills / tareas / base de conocimiento, con detalle y búsqueda conjunta
- 📦 **Skills como paquetes completos**: importa desde GitHub con el código de scripts incluido, revisa el código en el árbol de archivos, comprueba actualizaciones y diferencias, sincroniza tus Skills locales con un clic
- 🧭 Grupos + carpetas multinivel, vista en cuadrícula/carpeta, arrastrar para ordenar, importación masiva de marcadores del navegador
- 🐳 Monitorización de servidores y Docker: estado, logs, terminal, alertas, página de estado pública; agente con conexión inversa, instalación con un comando
- 🔐 Aislamiento multiusuario, inicio local / Google / GitHub / Passkey / OIDC SSO
- 🍉 UI minimalista en blanco y negro, claro/oscuro, móvil, 9 idiomas
- 🫧 **UI de cristal líquido**: cristal con refracción + fondos animados (aurora / píxeles retro / rayos / olas / montañas / color sólido / tu imagen), el cristal se puede apagar para ahorrar energía; preajustes Solo navegación / Navegación + contenido / Completo y guía inicial
- ⏰ **Sin olvidos**: recordatorios de vencimiento de tareas (antelación configurable, un solo envío por los canales de alerta); los monitores muestran los días restantes del certificado SSL, comprobado una vez al día con aviso de caducidad
- 📱 **PWA instalable**: «Instalar app» en ajustes, añádela a la pantalla de inicio a pantalla completa
- 🛠️ **Panel de administración dividido**: Sitio / Acceso / Correo / Usuarios / Auditoría; OIDC, Google/GitHub, envío de correo y registro abierto se configuran en el panel y se aplican al guardar, sin variables de entorno
- 🚀 Despliegue con un comando y cero configuración: SQLite + Redis integrado, un solo contenedor

## 🖼️ Vista previa

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| Integración con IA | Código completo de una Skill |
| --- | --- |
| ![Integración con IA](../assets/ai-dialog.png) | ![Árbol de archivos de una Skill](../assets/skill-files.png) |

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

## 🤖 Integración con IA

En la barra superior, «AI 接入» → tokens API: crea un token (marca qué colecciones puede tocar entre base de conocimiento / marcadores / prompts / Skills / tareas, caducidad de 7/30/60/90 días, personalizada o sin caducidad; el servidor nunca se expone). Tres formas de que la IA organice tu contenido, elige una:

1. **Importación por pegado (IA de chat)**: para IA que no pueden instalar Skills. Copia el texto guía, deja que organice, pega el resultado de vuelta y confirma la vista previa antes de escribir. Gratis, sin token. O el **asistente integrado**: tu propia clave de modelo y chat dentro del sitio, con tarjeta de confirmación antes de escribir.
2. **Copia la documentación API con un clic**: documentación completa + instrucciones; pégala en cualquier herramienta de IA, dale el token y puede llamar directamente. Recién creado el token, puedes copiar la versión con el token real incluido.
3. **Instala la Skill**: descarga [`skills/geeknav`](../../skills/geeknav) (o el zip desde la zona de tokens), ponla en el directorio de skills de tu herramienta y define `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN`. Pásale enlaces, tareas o documentos y dile «organízalo en nav»: clasifica, deduplica y escribe en lote en las cinco colecciones. Tus Skills locales se sincronizan como paquetes completos con `scripts/geeknav.py sync-skills` (SKILL.md + scripts y demás código); en el detalle puedes ver el código en el árbol de archivos y exportar el zip.

Antes de cada escritura en lote se guarda una instantánea automática: si la organización sale mal, restaura con un clic. La importación es idempotente, reintentar no crea duplicados.

Ejemplos de uso en la [guía de integración con IA](../ai-guide.md) (en chino); detalle de la API en [Personal Content API](../knowledge-base-api.en.md) (en inglés).

## 🗺️ Hoja de ruta (planificado)

Funciones previstas después de v0.5.0, **sin fechas ni orden prometidos**. Detalles en [ROADMAP.md](../../ROADMAP.md) (en chino): vista previa de organización con IA, extensión del navegador para guardar con un clic, MCP remoto, búsqueda semántica y preguntas, detección de enlaces muertos, sugerencias de fusión de duplicados, resumen diario, importadores Raindrop/Notion/Obsidian y línea de tiempo de operaciones de IA.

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

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
