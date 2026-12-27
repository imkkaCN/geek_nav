# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [未发布]

## [0.3.0] - 2026-12-27

- OIDC 单点登录（本地登录保留，配置后直跳 IdP）、原生账户中心。
- 公开服务状态页与状态徽章（`/status/<slug>`，博客可嵌入）。
- 搜索弹窗体验、首页区块显隐、全局切换按钮样式优化。
- compose 改单容器 `geeknav`（内嵌 Redis）；README 按 Sun-Panel 格式精简，九语言移入 `docs/readme/`，补移动端截图、鉴权说明与效果站点链接。

## [0.2.1] - 2026-12-26

- compose 精简到 22 行，复制即用；无 `.env` 可运行，端口内外默认 `2027`。
- README logo 与截图换站点原文件。

## [0.2.0]

- 一键安装零配置部署：`install.sh` / Docker Compose / `docker run`；默认 SQLite + 内置 Redis，可选外部 MySQL 与外部 Redis。
- 管理员邮箱+密码登录，未配自动生成并打印日志；首启种子常用网站 16 文件夹 / 225 站。

## [0.1.0] - 2026-12-26

首个发布版：导航（分组/文件夹、双地址、书签导入、公共/私有隔离）、Docker 管理与监控、Agent 反连/SSH、提示词/Skill/备忘/待办、邮箱验证码/Google/GitHub/Passkey 登录、9 种界面语言。
