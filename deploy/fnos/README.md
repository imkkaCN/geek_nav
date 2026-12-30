# GeekNav 飞牛 fnOS Docker 版（已弃用）

> 上架改用原生版 `deploy/fnos-native/`（非 Docker、双入口、安装向导），本目录仅保留备查。

Docker 应用包，镜像 `ghcr.io/imkkacn/geek_nav:latest`，宿主机端口 2027，数据存应用 var 目录（`${TRIM_PKGVAR}` → 容器 `/data`）。

## 目录

- `geeknav/`：应用包源（manifest / app/docker/docker-compose.yaml / app/ui/config / cmd/main / config/ / ICON*.PNG）
- `build.sh`：生成 x86、arm 两个签名 `.fpk` 到 `dist/`

## 签名与打包

1. 私钥 + CSR 在仓库外 `仓库外签名目录（FNOS_SIGN_DIR）`（私钥 600，勿入仓库、勿上传）。
2. 登录飞牛开发者中心 → 开发者证书 → 上传 `developer.csr`，签发后下载证书存为同目录 `developer.crt`。
3. 安装支持签名的 fnpack 后运行 `./build.sh`（本地调试可用 `./build.sh --nosign`，调试包不能上架）。
4. 在飞牛测试设备手动安装 `.fpk` 验证：安装、打开、登录、数据保存、启停状态。
5. 开发者中心创建应用（包名 `geeknav`，创建后不可改）→ 上传 x86/arm 两个 `.fpk` 等解析 → 上传商店截图（可用仓库 `docs/assets/` 真实截图）→ 填审核说明 → 提交审核 → 通过后手动「发布上线」。

## 注意

- manifest `platform` 每包只能填一个架构，build.sh 分别生成。
- arm 包要求镜像支持 `linux/arm64`；当前 GHCR 镜像若只有 amd64，需先给 CI 加多架构构建再提交 arm 包，否则只提交 x86。
- 证书有效期一年，到期前在开发者中心重新签发并重新打包。
