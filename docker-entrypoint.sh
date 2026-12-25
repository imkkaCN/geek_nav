#!/bin/sh
# GeekNav 容器入口：零配置默认 SQLite + 内嵌 Redis，数据落 /data 卷。
# - REDIS_URL 配了用外部 Redis，不启动内嵌；
# - REDIS_HOST 指向其它主机（compose 内置 redis 服务 / 外部实例）时不启动内嵌；
# - 否则（docker run 单容器）内嵌启动 redis-server，仅监听 127.0.0.1。
set -e
DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR" "${UPLOAD_DIR:-$DATA_DIR/uploads}" 2>/dev/null || true
# bind 挂载的 /data 可能属 root：以 root 启动时修正属主再降权；非 root 启动跳过
if [ "$(id -u)" = "0" ]; then
  chown -R app:app "$DATA_DIR" 2>/dev/null || true
fi

if [ -z "$REDIS_URL" ] && [ "${REDIS_EMBEDDED:-true}" != "false" ]; then
  case "${REDIS_HOST:-127.0.0.1}" in
    127.0.0.1|localhost)
      if command -v redis-server >/dev/null 2>&1; then
        # 端口已被占用（宿主真 Redis）时启动失败也不阻断，应用连现有那个
        redis-server --daemonize yes --bind 127.0.0.1 \
          $([ "$(id -u)" = "0" ] && echo "--user app") \
          --port "${REDIS_PORT:-6379}" --save '' --appendonly no \
          --dir /tmp --protected-mode no --logfile '' 2>/dev/null || true
      fi
      ;;
  esac
fi

if [ "$#" -gt 0 ]; then
  exec "$@"
fi
if [ "$(id -u)" = "0" ]; then
  exec su -s /bin/sh app -c 'exec node dist/main.js'
fi
exec node dist/main.js
