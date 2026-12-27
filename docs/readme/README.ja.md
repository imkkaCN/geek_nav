[ 简体中文 ](../../README.md) | [ English ](README.en.md) | **日本語** | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Docker 管理と監視を備えたセルフホスト型サーバー / NAS ナビゲーションパネル。ブラウザのホームページに。

> [!IMPORTANT]
> オープンソース化に向けて整理中です。リポジトリはまだ非公開で、機能やデプロイ方法はバージョンにより変わる場合があります。

## 😎 機能

- 🍉 黒白ミニマル UI、ダーク/ライト/システム連動、モバイル対応
- 🧭 グループ + フォルダ、ドラッグ並び替え、右クリックメニュー、長押し編集
- 🔀 LAN / WAN 二重アドレスをワンクリック切替、リンク状態チェック
- 🌐 公共 + プライベート資源のマルチユーザー分離、公共項目はユーザーごとに非表示可
- 🔍 検索ボックスは Enter で選択中の検索エンジンへ、ブラウザブックマーク取込対応
- 🐳 Docker 管理：コンテナ / Compose の起動・停止、ログ、ターミナル、デプロイ
- 📈 サーバーとサービス監視：CPU/メモリ/ディスク/ネットワーク曲線、信号灯、アラートチャネル
- 🤖 Agent 逆接続または SSH でサーバー追加、ワンコマンド導入、権限レベル分け
- 🧩 プロンプト / Skill / メモ / Todo、カードとリスト表示
- 🔐 メールコード、Google、GitHub、Passkey ログイン（未登録でも自動作成）
- 🌍 UI 9 言語対応

## 🖼️ プレビュー

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 デプロイ

単一コンテナ（フロントエンド + API 同一ポート）。データベースと Redis は既存インスタンス（MySQL 5.7+ / Redis、専用 DB とアカウント）を使用：

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- パネルのドメインは CDN 経由可。Agent アドレス `AGENT_PUBLIC_URL` は直連必須で CDN 不可（`.env.example` 参照）。
- 書き込み操作 / ターミナルは既定で無効。必要に応じて `.env` で `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` を有効化。
- ローカル Docker socket は既定で無効。必要なら `OPS_ALLOW_LOCAL_SOCKET=true`。
- `MASTER_KEY` はサーバー資格情報の暗号化用。DB バックアップとは別に保管してください。

## 🎨 サイトカスタマイズ

管理者は「個人センター → 管理者 → サイト設定」でサイト名、サブタイトル、アイコン、Favicon（アップロード可）、フッター、届出番号、連絡先、一言の切替/API を変更できます。フッター最下部の GeekNav リポジトリと作者ホームページのクレジットは現時点で削除・変更できません。

## 🧱 プロジェクト構成

- `apps/web-react` — React + TypeScript + Tailwind + shadcn/Animate/Cult 三層 UI
- `apps/api` — NestJS + TypeORM（MySQL）+ Redis；Agent 逆接続（Python / Go 静的バイナリ）

## 🏖️ コミュニティと作者

作者：**imkkaCN** · [リポジトリ](https://github.com/imkkaCN/geek_nav) · [作者ホームページ](https://hexkk.com)

## ❤️ 謝辞

ナビゲーションの形態は [Sun-Panel](https://github.com/hslr-s/sun-panel) など優れたセルフホストパネルを参考にしました。

## 📄 ライセンス

未定。正式なオープンソース公開時にリポジトリと共に公表します。
