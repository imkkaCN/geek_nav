[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | **Русский**

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Самостоятельно размещаемая панель навигации для серверов и NAS с управлением Docker и мониторингом — домашняя страница браузера.

> [!IMPORTANT]
> Проект готовится к открытому исходному коду; репозиторий пока не публичен, функции и развёртывание могут меняться между версиями.

## 😎 Возможности

- 🍉 Минималистичный чёрно-белый интерфейс, тёмная/светлая/системная тема, мобильная версия
- 🧭 Группы + папки, перетаскивание для сортировки, контекстные меню, долгое нажатие для правки
- 🔀 Двойные адреса LAN / WAN с переключением в один клик и проверкой статуса ссылок
- 🌐 Публичные + личные ресурсы с изоляцией пользователей; публичное можно скрывать для каждого пользователя
- 🔍 Поиск запускает выбранный поисковик по Enter; импорт закладок браузера
- 🐳 Управление Docker: контейнеры / Compose, логи, терминал, развёртывание
- 📈 Мониторинг серверов и сервисов: графики CPU/памяти/диска/сети, светофоры, каналы оповещений
- 🤖 Агент с обратным подключением или SSH, установка одной командой, уровни возможностей
- 🧩 Промпты / Skills / Заметки / Задачи карточками и списком
- 🔐 Код по почте, Google, GitHub и Passkey (аккаунт создаётся автоматически)
- 🌍 Интерфейс на 9 языках

## 🖼️ Скриншоты

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Развёртывание

Развёртывание одним контейнером (фронтенд + API на одном порту); база данных и Redis — ваши существующие экземпляры (MySQL 5.7+ / Redis, отдельная база и учётная запись):

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- Домен панели может быть за CDN; адрес агента `AGENT_PUBLIC_URL` должен быть прямым, никогда через CDN (см. `.env.example`).
- Запись / терминал по умолчанию выключены; при необходимости включите `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` в `.env`.
- Локальный сокет Docker по умолчанию выключен; при необходимости `OPS_ALLOW_LOCAL_SOCKET=true`.
- `MASTER_KEY` шифрует учётные данные серверов — храните отдельно от резервных копий базы.

## 🎨 Настройка сайта

Администратор может менять заголовок, подзаголовок, иконку, favicon (с загрузкой), подвал, регистрационные номера, контакты и переключатель/API hitokoto в Профиль → Админ → Настройки сайта. Кредит репозитория GeekNav и страницы автора в самом низу подвала пока нельзя удалить или изменить.

## 🧱 Структура проекта

- `apps/web-react` — React + TypeScript + Tailwind + трёхслойный UI shadcn/Animate/Cult
- `apps/api` — NestJS + TypeORM (MySQL) + Redis; агент с обратным подключением (Python / статический бинарь Go)

## 🏖️ Сообщество и автор

Автор：**imkkaCN** · [Репозиторий](https://github.com/imkkaCN/geek_nav) · [Страница автора](https://hexkk.com)

## ❤️ Благодарности

Форма навигации вдохновлена панелями вроде [Sun-Panel](https://github.com/hslr-s/sun-panel).

## 📄 Лицензия

Пока не определена; будет опубликована вместе с репозиторием при открытии кода.
