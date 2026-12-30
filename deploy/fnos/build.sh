#!/bin/bash
# GeekNav 飞牛 fnOS 打包：x86 / arm 各一个签名 .fpk
# 前置：fnpack（支持签名版）在 PATH；签名材料在 仓库外 FNOS_SIGN_DIR
#       developer.key（私钥，勿入仓库）+ developer.crt（开发者中心签发下载）
# 用法：./build.sh            # 签名打包两个架构
#       ./build.sh --nosign   # 本地调试包（不能上架）
set -euo pipefail

cd "$(dirname "$0")"
SIGN_DIR="${FNOS_SIGN_DIR:-$HOME/.fnos-signing}"
NOSIGN=""
[ "${1:-}" = "--nosign" ] && NOSIGN="--nosign"

command -v fnpack >/dev/null || { echo "未找到 fnpack，请先按飞牛开发者文档安装支持签名的版本"; exit 1; }

if [ -z "$NOSIGN" ]; then
  [ -f "$SIGN_DIR/developer.key" ] || { echo "缺 $SIGN_DIR/developer.key"; exit 1; }
  [ -f "$SIGN_DIR/developer.crt" ] || { echo "缺 $SIGN_DIR/developer.crt（先上传 developer.csr 到开发者中心签发下载）"; exit 1; }
fi

mkdir -p dist
for platform in x86 arm; do
  work="$(mktemp -d)"
  cp -R geeknav/. "$work/"
  sed -i.bak "s/^platform=.*/platform=$platform/" "$work/manifest"
  rm -f "$work/manifest.bak"
  chmod +x "$work/cmd/main"
  (
    cd "$work"
    if [ -n "$NOSIGN" ]; then
      fnpack build --nosign
    else
      fnpack build --key "$SIGN_DIR/developer.key" --cert "$SIGN_DIR/developer.crt"
    fi
  )
  version="$(grep '^version=' "$work/manifest" | cut -d= -f2)"
  mv "$work"/*.fpk "dist/geeknav_${version}_${platform}.fpk"
  rm -rf "$work"
  echo "已生成 dist/geeknav_${version}_${platform}.fpk"
done
