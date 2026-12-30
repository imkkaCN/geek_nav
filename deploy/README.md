# GeekNav 各版本说明

主代码只有一份（`apps/`），各平台版本只是打包方式不同，功能一致
（平台特有适配收在各自 `deploy/` 目录，主代码只做通用适配）。

| 版本 | 适用 | 架构 | 状态 | 说明 |
|---|---|---|---|---|
| Docker 镜像 | 任意能跑 Docker 的机器/NAS | amd64 + arm64（多架构 manifest） | ✅ 正式 | `ghcr.io/imkkacn/geek_nav:latest`，零配置单容器，见 [部署文档](../docs/deployment.md) |
| fpk（飞牛 fnOS） | 飞牛 NAS 应用中心 | x86_64 | ✅ 已打包待上架 | 原生版非 Docker，桌面网关 + 直连双入口、安装向导，见 [fnos-native](fnos-native/README.md)；arm 机型暂用 Docker 版 |
| spk（群晖 Synology） | 群晖 DSM 套件中心 | — | 🚧 未提供 | 群晖用户先用 Docker 版（Container Manager 导入 Compose 即可）；spk 打包在计划中，未发布前不要下第三方包 |
| ipk（OpenWrt） | OpenWrt 路由器 | — | 🚧 未提供 | 路由器性能/存储有限，未做 ipk；同局域网机器跑 Docker 版，路由器只做访问入口 |

选版原则：飞牛用 fpk（应用中心安装、向导建管理员）；其他 NAS/服务器用 Docker；
arm64 设备（树莓派、arm NAS）拉同一 Docker 镜像 tag 自动匹配架构。
