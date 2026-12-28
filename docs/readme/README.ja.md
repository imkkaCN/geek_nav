[ 简体中文 ](../../README.md) | [ English ](README.en.md) | **日本語** | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Docker 管理と監視を備えたセルフホスト型サーバー / NAS ナビゲーションパネル。ブラウザのホームページに。

> [!IMPORTANT]
> オープンソース化に向けて整理中。リポジトリはまだ非公開で、機能やデプロイ方法はバージョンにより変わる場合があります。

🌐 デモサイト：[nav.imkka.cn](https://nav.imkka.cn) · [公開ステータスページ](https://nav.imkka.cn/status/imkka)

## 😎 機能

- 🍉 黒白ミニマル UI、ダーク/ライト、モバイル対応
- 🧭 グループ + フォルダ、ドラッグ並び替え、長押し編集
- 🔀 LAN / WAN 二重アドレスをワンクリック切替
- 🌐 公共 + プライベート資源、マルチユーザー分離
- 🔍 Web 検索、ブラウザブックマーク取込
- 🐳 Docker 管理：起動/停止、ログ、ターミナル、デプロイ
- 📈 サーバーとサービス監視、アラート、公開ステータスページ
- 🤖 Agent 逆接続または SSH、ワンコマンド導入
- 🧩 プロンプト / Skill / メモ / Todo
- 🔐 ローカルログインまたは OIDC SSO、UI 9 言語

## 🖼️ プレビュー

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

## 🐳 クイックデプロイ

既定でゼロ設定：SQLite + 内蔵 Redis、`.env` 不要。管理者未設定時は自動生成されログに出力されます。<http://127.0.0.1:2027> を開いてください。

### ワンクリック導入スクリプト（推奨）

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

### 単一コンテナ（docker run）

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 認証

ローカルログイン（メールパスワード / メールコード / Google / GitHub / Passkey）、または OIDC SSO（`OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI` の4項目が揃った時のみ有効、コールバック `/api/auth/oidc/callback`）。詳細は[デプロイドキュメント](../deployment.md)へ。

## 🤖 AI 連携

AI に整理させる方法は3つ、合うものを1つ選んでください：チャット AI 用の**貼り付けインポート**（無料・トークン不要）、**内蔵アシスタント**（自分のモデル Key でサイト内チャット、書き込み前に確認）、AI ツール用の **API トークン / Skill**（権限付きトークン、API ドキュメント一括コピー、Skill インストール、ローカル Skill のソース一式同期）。一括書き込みは自動スナップショット＋冪等です。

## 📚 ドキュメント

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ 謝辞

形態と機能は以下のオープンソースプロジェクトを参考にし、コードは独立実装です：

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI は [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

作者: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 ライセンス

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
