# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [未发布]

- 一键安装：`install.sh` / Docker Compose / `docker run` 三种方式零配置部署；默认 SQLite（数据卷 `/data`）+ 内置 Redis，可选外部 MySQL（`DB_TYPE=mysql`）与外部 Redis（`REDIS_URL`）。
- 管理员：`ADMIN_EMAIL` + `ADMIN_PASSWORD` 首次启动创建，邮箱+密码登录（重启不覆盖已有密码）；与邮箱验证码 / Google / GitHub / Passkey 并存。
- 初始数据：首启种子 public「常用网站」16 文件夹 / 225 站，图标随镜像打包本地提供；站点 icon 为现行黑白 G logo。

## [0.1.0] - 2026-12-26

首个发布版。

- 仓库整理为 `geek_nav`：React 前端 + NestJS API 源码、9 语言 README、开发/部署/架构/分支发布文档。
- 登录：邮箱验证码、Google、GitHub、Passkey 无感登录（未注册自动建号）。
- 导航：分组/文件夹、拖拽排序、内网/外网双地址、书签导入、公共/私有资源隔离。
- Docker 管理与服务器/服务监控，Agent 反连或 SSH 接入，能力分级授权。
- 提示词 / Skill / 备忘 / 待办。
- 多语言：9 种界面语言，后加文案已补齐；一言内容保持中文原文不翻译。
