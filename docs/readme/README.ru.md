[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | **Русский**

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Самостоятельно размещаемая панель навигации для сервера и NAS с управлением Docker и мониторингом — ваша домашняя страница.

> [!IMPORTANT]
> Готовится к открытию исходного кода; репозиторий пока не публичный, функции и развёртывание могут меняться между версиями.

🌐 Живое демо: [nav.imkka.cn](https://nav.imkka.cn) · [Публичная страница статуса](https://nav.imkka.cn/status/imkka)

## 😎 Возможности

- 🍉 Чёрно-белый интерфейс, тёмная/светлая тема, мобильная версия
- 🧭 Группы + папки, сортировка перетаскиванием, долгое нажатие для правки
- 🔀 Двойные адреса LAN / WAN, переключение в один клик
- 🌐 Публичные + приватные ресурсы, изоляция пользователей
- 🔍 Поиск в вебе, импорт закладок
- 🐳 Управление Docker: старт/стоп, логи, терминал, деплой
- 📈 Мониторинг серверов и сервисов, оповещения, публичная страница статуса
- 🤖 Агент с обратным подключением или SSH, установка одной командой
- 🧩 Промпты / Skills / Заметки / Задачи
- 🔐 Локальный вход или OIDC SSO, 9 языков интерфейса

## 🖼️ Предпросмотр

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

## 🐳 Быстрое развёртывание

Ноль конфигурации по умолчанию: SQLite + встроенный Redis, без `.env`; администратор создаётся автоматически и печатается в лог. Откройте <http://127.0.0.1:2027>.

### Скрипт установки в один клик (рекомендуется)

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

### Один контейнер (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Аутентификация

Локальный вход (пароль / код по почте / Google / GitHub / Passkey) или OIDC SSO (только при всех четырёх: `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`, callback `/api/auth/oidc/callback`). Подробнее в [документации по развёртыванию](../deployment.md).

## 🤖 Интеграция с ИИ

Три способа поручить ИИ организацию контента — выберите один: **импорт вставкой** для чат-ИИ (бесплатно, без токена), **встроенный ассистент** (свой ключ модели, подтверждение перед записью) или **API-токен / Skill** для ИИ-инструментов (токены с правами, копирование документации API в один клик, синхронизация локальных Skills полными пакетами). Массовые записи автоматически создают снимки и идемпотентны.

## 📚 Документация

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Благодарности

Форма и функции вдохновлены этими открытыми проектами; код — независимая реализация:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI построен на [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Автор: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 Лицензия

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
