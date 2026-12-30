#!/bin/bash
# GeekNav 飞牛原生版（非 Docker）：install_dep_apps=nodejs_v22 用飞牛官方 Node22，
# 包内带后端 dist + 前端 public + prod node_modules（linux x64，Node22 ABI）。
# 前置：Node 22（构建机）、fnpack 签名版、仓库外 FNOS_SIGN_DIR 证书。
set -euo pipefail
cd "$(dirname "$0")"; ROOT="../.."; SIGN_DIR="${FNOS_SIGN_DIR:-$HOME/.fnos-signing}"
node -v | grep -q '^v22' || { echo "需要 Node 22 构建（原生模块 ABI 对齐飞牛 nodejs_v22）"; exit 1; }
# 双入口：前端根路径构建（直连 NAS_IP:2027 可开），fnOS 网关入口靠
# gateway.js 重写资源/API 路径 + 前端运行时识别 /app/geeknav 基路径。
VITE_USE_MOCK=0 npm --prefix "$ROOT/apps/web-react" run build
npm --prefix "$ROOT/apps/api" run build
work="$(mktemp -d)"; cp -R geeknav/. "$work/"
# 图标二进制不入仓库：缺失时用前端构建生成的 PWA 图标补齐
[ -f "$work/ICON.PNG" ] || cp "$ROOT/apps/web-react/public/icon-192.png" "$work/ICON.PNG"
[ -f "$work/ICON_256.PNG" ] || cp "$ROOT/apps/web-react/public/icon-512.png" "$work/ICON_256.PNG"
mkdir -p "$work/app/ui/images"
[ -f "$work/app/ui/images/icon_64.png" ] || cp "$work/ICON.PNG" "$work/app/ui/images/icon_64.png"
[ -f "$work/app/ui/images/icon_256.png" ] || cp "$work/ICON_256.PNG" "$work/app/ui/images/icon_256.png"
mkdir -p "$work/app/server/skills"
cp -R "$ROOT/apps/api/dist" "$work/app/server/dist"
cp -R "$ROOT/apps/web-react/dist" "$work/app/server/public"
cp gateway.js "$work/app/server/gateway.js"
cp "$ROOT/apps/api/package.json" "$ROOT/apps/api/package-lock.json" "$work/app/server/"
cp -R "$ROOT/apps/api/agent" "$work/app/server/agent" 2>/dev/null || true
cp -R "$ROOT/skills/geeknav" "$work/app/server/skills/" 2>/dev/null || true
(cd "$work/app/server" && npm ci --omit=dev --no-audit --no-fund)
find "$work/app/server/node_modules" "$work/app/server/dist" -name "*.map" -delete
find "$work/app/server/node_modules" -type d -name obj.target -prune -exec rm -rf {} + 2>/dev/null || true
find "$work/app/server/node_modules" -iname "*.md" -delete; rm -f "$work/app/server/package-lock.json"
chmod +x "$work/cmd/"*
mkdir -p dist; (cd "$work" && fnpack build --key "$SIGN_DIR/developer.key" --cert "$SIGN_DIR/developer.crt")
version="$(grep '^version=' "$work/manifest" | cut -d= -f2)"
mv "$work"/*.fpk "dist/geeknav_${version}_x86_native.fpk"; rm -rf "$work"
echo "已生成 dist/geeknav_${version}_x86_native.fpk"
