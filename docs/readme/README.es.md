[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | **Español** | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Panel de navegación autoalojado para servidores y NAS, con gestión de Docker y monitorización: tu página de inicio.

> [!IMPORTANT]
> El proyecto se está preparando para ser de código abierto; el repositorio aún no es público y las funciones/despliegue pueden cambiar entre versiones.

## 😎 Características

- 🍉 Interfaz mínima en blanco y negro, tema oscuro/claro/sistema, apta para móvil
- 🧭 Grupos + carpetas, arrastrar para ordenar, menú contextual, edición con pulsación larga
- 🔀 Direcciones LAN / WAN con cambio en un clic y comprobación de estado
- 🌐 Recursos públicos + privados con aislamiento multiusuario; lo público se puede ocultar por usuario
- 🔍 El buscador ejecuta el motor elegido con Enter; importación de marcadores del navegador
- 🐳 Gestión de Docker: contenedores / Compose, registros, terminal, despliegue
- 📈 Monitorización de servidores y servicios: gráficas de CPU/memoria/disco/red, semáforos, canales de alerta
- 🤖 Agente con conexión inversa o SSH, instalación con un comando, niveles de capacidad
- 🧩 Prompts / Skills / Notas / Tareas con vista de tarjetas y lista
- 🔐 Código por correo, Google, GitHub y Passkey (cuenta automática, sin registro)
- 🌍 Interfaz en 9 idiomas

## 🖼️ Capturas

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Despliegue

Despliegue en un solo contenedor (frontend + API en un puerto); la base de datos y Redis usan tus instancias existentes (MySQL 5.7+ / Redis, base y cuenta dedicadas):

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- El dominio del panel puede ir tras un CDN; la dirección del agente `AGENT_PUBLIC_URL` debe ser directa, nunca vía CDN (ver `.env.example`).
- Las operaciones de escritura / terminal están desactivadas por defecto; activa `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` en `.env` si hace falta.
- El socket local de Docker está desactivado por defecto; usa `OPS_ALLOW_LOCAL_SOCKET=true` si lo necesitas.
- `MASTER_KEY` cifra las credenciales de servidores: guárdala separada de las copias de la base de datos.

## 🎨 Personalización del sitio

El administrador puede cambiar título, subtítulo, icono, favicon (con subida), pie de página, números de registro, contacto y el interruptor/API de hitokoto en Perfil → Admin → Ajustes del sitio. El crédito del repositorio GeekNav y la página del autor al final del pie no se puede eliminar ni editar por ahora.

## 🧱 Estructura del proyecto

- `apps/web-react` — React + TypeScript + Tailwind + UI de tres capas shadcn/Animate/Cult
- `apps/api` — NestJS + TypeORM (MySQL) + Redis; agente con conexión inversa (Python / binario estático Go)

## 🏖️ Comunidad y autor

Autor：**imkkaCN** · [Repositorio](https://github.com/imkkaCN/geek_nav) · [Página del autor](https://hexkk.com)

## ❤️ Agradecimientos

La forma de navegación se inspiró en paneles autoalojados como [Sun-Panel](https://github.com/hslr-s/sun-panel).

## 📄 Licencia

Por decidir; se publicará con el repositorio al abrir el código.
