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

Самостоятельно размещаемая навигация, где ИИ управляет вашей коллекцией (закладки / промпты / Skills / задачи / база знаний), плюс мониторинг серверов и Docker.

🌐 Живое демо: [nav.imkka.cn](https://nav.imkka.cn) · [Публичная страница статуса](https://nav.imkka.cn/status/imkka)

## 😎 Возможности

- 🤖 **ИИ управляет коллекцией**: три способа, выберите один — импорт вставкой (чат-ИИ, бесплатно, без токена), встроенный ассистент (свой ключ модели, чат на сайте), токен + Skill (Muse / Trae и другие ИИ-инструменты читают и пишут напрямую)
- 🛟 **Неудачно разложил? Восстановите**: автоматический снимок перед массовой записью, восстановление в один клик; идемпотентный импорт — повтор не создаёт дублей; токен касается только пяти коллекций, сервер никогда не открывается
- 🧩 **Пять коллекций на одном сайте**: закладки / промпты / Skills / задачи / база знаний, детали по клику, общий поиск
- 📦 **Skills целыми пакетами**: импорт с GitHub вместе с исходниками scripts, просмотр кода в дереве файлов, проверка обновлений и различий, синхронизация локально установленных Skills в один клик
- 🧭 Группы + многоуровневые папки, вид сеткой/папками, сортировка перетаскиванием, массовый импорт закладок браузера
- 🐳 Мониторинг серверов и Docker: статус, логи, терминал, оповещения, публичная страница статуса; агент с обратным подключением, установка одной командой
- 🔐 Изоляция пользователей, локальный вход / Google / GitHub / Passkey / OIDC SSO
- 🍉 Минималистичный чёрно-белый интерфейс, тёмная/светлая тема, мобильная версия, 9 языков
- 🫧 **Интерфейс «жидкое стекло»**: преломляющее стекло + анимированные обои (аврора / ретро-пиксели / лучи / волны / горы / сплошной цвет / своё изображение), стекло можно выключить для экономии энергии; пресеты Только навигация / Навигация + контент / Полный и тур при первом запуске
- ⏰ **Ничего не пропустите**: напоминания о сроках задач (время опережения настраивается, отправка один раз через каналы оповещений); мониторы сервисов показывают оставшиеся дни SSL-сертификата, проверка раз в день с предупреждением об истечении
- 📱 **Устанавливаемое PWA**: «Установить приложение» в настройках, добавление на главный экран в полноэкранном режиме
- 🛠️ **Разделённая админка**: Сайт / Вход / Почта / Пользователи / Аудит; OIDC, Google/GitHub, отправка почты и открытая регистрация настраиваются в админке и применяются при сохранении — без переменных окружения
- 🚀 Развёртывание одной командой, ноль конфигурации: SQLite + встроенный Redis, один контейнер

## 🖼️ Предпросмотр

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| Интеграция с ИИ | Исходники Skill целиком |
| --- | --- |
| ![Интеграция с ИИ](../assets/ai-dialog.png) | ![Дерево файлов Skill](../assets/skill-files.png) |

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

В верхней панели «AI 接入» → API-токены: создайте токен (отметьте доступные коллекции из пяти — база знаний / закладки / промпты / Skills / задачи, срок 7/30/60/90 дней, свой или бессрочный; сервер никогда не открывается). Три способа поручить ИИ организацию контента — выберите один:

1. **Импорт вставкой (чат-ИИ)**: для ИИ, куда Skill не поставить. Скопируйте текст-подсказку, дайте ему разложить, вставьте результат обратно и подтвердите предпросмотр перед записью. Бесплатно, без токена. Или **встроенный ассистент**: свой ключ модели, чат прямо на сайте, карточка подтверждения перед записью.
2. **Копирование документации API в один клик**: полная документация + инструкции; вставьте в ИИ-инструмент, дайте токен — и он вызывает API напрямую. Сразу после создания можно скопировать версию с настоящим токеном.
3. **Установка Skill**: скачайте [`skills/geeknav`](../../skills/geeknav) (или zip из зоны токенов), положите в каталог skills вашего инструмента, задайте `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN`. Отдайте ему ссылки, задачи или документы со словами «разложи в nav»: классифицирует, уберёт дубли и массово запишет в пять коллекций. Локально установленные Skills синхронизируются целыми пакетами через `scripts/geeknav.py sync-skills` (SKILL.md + scripts и остальные исходники); на странице деталей код виден в дереве файлов, пакет экспортируется в zip.

Перед каждой массовой записью автоматически сохраняется снимок: если раскладка неудачная, восстановите в один клик. Импорт идемпотентен, повтор не создаёт дублей.

Примеры — в [руководстве по интеграции с ИИ](../ai-guide.md) (на китайском), детали API — в [Personal Content API](../knowledge-base-api.en.md) (на английском).

## 🗺️ Дорожная карта (в планах)

Функции после v0.5.0, **без обещанных сроков и порядка**. Подробнее в [ROADMAP.md](../../ROADMAP.md) (на китайском): предпросмотр и подтверждение перед реорганизацией ИИ, расширение браузера для сохранения в один клик, удалённый MCP, семантический поиск и вопросы, проверка мёртвых ссылок, предложения по объединению дублей, ежедневная сводка, импорт из Raindrop/Notion/Obsidian и журнал операций ИИ.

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
