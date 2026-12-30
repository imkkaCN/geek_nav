# GeekNav 飞牛 fnOS 原生版（非 Docker）

飞牛上架用这个包。主代码（`apps/`）是通用实现，不含飞牛专用逻辑；
飞牛特有的东西全部收在 `deploy/fnos-native/`：

| 飞牛特有 | 位置 | 说明 |
|---|---|---|
| 安装向导 | `geeknav/wizard/install` | 安装时填管理员邮箱/密码、访问端口（默认 2027）、开放注册（默认关） |
| 统一网关入口 | `geeknav/app/ui/config` + `gateway.js` | 桌面图标走 `/app/geeknav` 网关（`app.sock`），网关转发到后端端口并重写资源/API 路径、适配 iframe 安全头 |
| 生命周期脚本 | `geeknav/cmd/*` | 启停/状态、向导值落盘、首次启动建管理员、探测 NAS 内网 IP 注入直连地址 |
| 包元数据 | `geeknav/manifest`、`config/`、图标 | `install_dep_apps=nodejs_v22` 用飞牛官方 Node 22，包内不带运行时；以应用账号运行、无共享目录授权 |

主代码为此只做了通用适配（任何子路径部署都适用）：前端运行时识别基路径
（路由/API/Service Worker）、后端 `FRAME_ANCESTORS=self` 可配置、
`GEEKNAV_DIRECT_BASE_URL` 直连地址下发、注册/运维开关存数据库。

## 双入口

- **桌面入口**：飞牛桌面图标 → 统一网关 `/app/geeknav`（HTTPS 桌面嵌 http 端口会被混合内容拦截，所以必须走网关）。
- **直连入口**：浏览器打开 `http://NAS_IP:端口`（默认 2027，后端听 `0.0.0.0:端口`）；Agent 也连同一端口。
- Agent/Skill 安装命令默认直连地址（启动时探测内网 IP 注入），界面可切换外网域名。

## 数据与运行

- 数据在 `TRIM_PKGVAR`（SQLite + uploads + 密钥），升级/重装保留。
- 不带 Redis：`DISABLE_REDIS=true` 内存降级（重启需重新登录，单机够用）。
- Docker 写操作/终端在「管理后台 → 站点设置 → 运维功能」开启（默认关），与部署方式无关。
- 包约 20MB，x86；arm 需 arm64 构建机重打原生模块。

## 构建与上架

1. Node 22 环境运行 `./build.sh`（原生模块 ABI 对齐飞牛 `nodejs_v22`）。
2. 签名材料放仓库外，用 `FNOS_SIGN_DIR` 指向含 `developer.key`/`developer.crt` 的目录（私钥勿入仓库）。
3. 产物 `dist/geeknav_<版本>_x86_native.fpk`，先在飞牛设备手动安装验证（向导、桌面打开、直连、登录、Agent），再到开发者中心上传提交审核；审核通过后手动发布。
4. 介绍文案只平实带开源仓库与在线演示链接，不写引流/下载引导话术；审核说明写清：数据存本地、无云端账号、非 root 最小权限、远程功能均由用户自配、向导账号即管理员账号。
