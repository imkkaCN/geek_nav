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

セルフホスト型ナビゲーション。AI がコレクション（ブックマーク / プロンプト / Skill / Todo / ナレッジベース）を管理し、サーバーと Docker の監視も兼ねます。

🌐 デモサイト：[nav.imkka.cn](https://nav.imkka.cn) · [公開ステータスページ](https://nav.imkka.cn/status/imkka)

## 😎 機能

- 🤖 **AI がコレクションを管理**：3つの方法から1つ——貼り付けインポート（チャット AI、無料・トークン不要）、内蔵アシスタント（自分のモデル Key でサイト内チャット）、トークン + Skill（Muse / Trae などの AI ツールが直接読み書き）
- 🛟 **整理ミスも復元可能**：一括書き込み前に自動スナップショット、ワンクリック復元。冪等インポートで再試行しても重複なし。トークンは5種類のコレクションのみ、サーバー関連は常に開放されません
- 🧩 **5種類を1サイトに**：ブックマーク / プロンプト / Skill / Todo / ナレッジベース。詳細表示、横断検索
- 📦 **Skill を丸ごと保存**：GitHub リンクから scripts を含むソース一式を取込、ファイルツリーでコード閲覧、更新チェックで差分確認、ローカル導入済み Skill をワンクリック同期
- 🧭 グループ + 多階層フォルダ、グリッド/フォルダ表示切替、ドラッグ並び替え、ブラウザブックマーク一括取込
- 🐳 サーバーと Docker 監視：状態・ログ・ターミナル・アラート・公開ステータスページ。Agent は逆接続、ワンコマンド導入
- 🔐 マルチユーザー分離、ローカルログイン / Google / GitHub / Passkey / OIDC SSO
- 🍉 黒白ミニマル UI、ダーク/ライト、モバイル対応、UI 9言語
- 🫧 **リキッドグラス UI**：屈折ガラス + アニメーション壁紙（オーロラ/レトロピクセル/光線/波/山並み/単色/アップロード）、ガラスは設定でオフ可能；ナビのみ / ナビ+コンテンツ / フルの3プリセットと初回ガイド
- ⏰ **通知漏れなし**：Todo 期限リマインダー（事前時間設定可、アラート経由で1回だけ）；サービス監視で SSL 証明書の残日数を表示、1日1回チェックし期限前に警告
- 📱 **PWA インストール対応**：設定の「アプリをインストール」からホーム画面に追加して全画面表示
- 🛠️ **管理画面を分割**：サイト / ログイン / メール / ユーザー / 監査；OIDC・Google/GitHub・メール送信・登録開放は管理画面で設定し保存即反映、環境変数不要
- 🚀 ワンコマンド・ゼロ設定デプロイ：SQLite + 内蔵 Redis、単一コンテナ

## 🖼️ プレビュー

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| AI 連携 | Skill ソース一式 |
| --- | --- |
| ![AI 連携](../assets/ai-dialog.png) | ![Skill ファイルツリー](../assets/skill-files.png) |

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

トップバーの「AI 接入」→ API トークンでトークンを作成（ナレッジベース / ブックマーク / プロンプト / Skill / Todo の5種類をチェックで選択、有効期限は 7/30/60/90 日・カスタム・無期限、サーバー関連は常に開放されません）。AI に整理させる方法は3つ、合うものを1つ選んでください：

1. **貼り付けインポート（チャット AI）**：Skill を入れられないチャット AI 用。定型文をコピーして整理させ、結果を貼り戻してプレビュー確認後に書き込み。無料・トークン不要。または**内蔵アシスタント**：自分のモデル Key を入れてサイト内で直接チャット、書き込み前に確認カード。
2. **API ドキュメントをワンクリックコピー**：完全なドキュメント＋使い方をコピーし、AI ツールに貼ってトークンを渡せばそのまま呼び出せます。作成直後は実トークン入りの版もコピー可能。
3. **Skill をインストール**：[`skills/geeknav`](../../skills/geeknav) をダウンロード（サイト内のトークン画面から zip も可）、AI ツールの skills ディレクトリに置き、環境変数 `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN` を設定。リンク・Todo・ドキュメントを渡して「nav に整理して」と言えば、分類・重複排除して5種類へ一括書き込み。ローカル導入済み Skill は `scripts/geeknav.py sync-skills` でソース一式（SKILL.md + scripts など）を同期でき、詳細ページのファイルツリーでソース閲覧・zip 書き出しも可能。

一括書き込み前には自動でスナップショットを保存するので、整理を間違えてもワンクリックで復元できます。インポートは冪等で、再試行しても重複しません。

使い方の例は [AI 連携ガイド](../ai-guide.md)（中国語）、API の詳細は [Personal Content API](../knowledge-base-api.en.md)（英語）へ。

## 🗺️ ロードマップ（計画中）

v0.5.0 以降に計画している機能です。**時期と順序の約束はありません**。詳細は [ROADMAP.md](../../ROADMAP.md)（中国語）をご覧ください。AI 整理プレビュー確認、ブラウザ拡張ワンクリック保存、リモート MCP、セマンティック検索/質問応答、リンク切れ検出、重複マージ提案、デイリーダイジェスト、Raindrop/Notion/Obsidian インポート、AI 操作タイムライン。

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
