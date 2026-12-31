# GeekNav 单容器零配置：默认 SQLite（/data 卷）+ 内嵌 Redis（entrypoint 启动），
# docker run 一条命令即可用；配 DB_TYPE=mysql / REDIS_URL 切外部 MySQL/Redis。
# 一个进程同端口：前端静态 public/ + 上传图片 /uploads + Nest API /api，
# 终端 WebSocket 同进程透传。
# 构建上下文 = 仓库根（apps/api + apps/web-react）。
#
# 前端：apps/web-react（React）。

# Agent 静态二进制（无 python3 机器用）：Go 交叉编译 amd64/arm64/arm，零依赖
# 构建阶段钉 BUILDPLATFORM 原生执行，不走 QEMU 模拟（产物架构无关/已交叉编译）；
# 只有 prod-deps（better-sqlite3 原生模块）与 runtime 按目标架构构建。
FROM --platform=$BUILDPLATFORM golang:1.23-alpine AS agent-build
WORKDIR /agent
COPY apps/api/agent-go/go.mod apps/api/agent-go/main.go ./
RUN for arch in amd64 arm64 arm; do \
      CGO_ENABLED=0 GOOS=linux GOARCH=$arch go build -trimpath -ldflags '-s -w' -o /out/geeknav-agent-linux-$arch . || exit 1; \
    done && ls -lh /out

FROM --platform=$BUILDPLATFORM node:22-alpine AS web-build
WORKDIR /web
COPY apps/web-react/package.json apps/web-react/package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000
COPY apps/web-react/tsconfig.json apps/web-react/vite.config.ts apps/web-react/index.html ./
COPY apps/web-react/scripts ./scripts
COPY apps/web-react/public ./public
COPY apps/web-react/src ./src
# 同源 /api；显式关 mock，绝不把预览假数据打进包
ENV VITE_API_BASE=/api VITE_USE_MOCK=0
RUN npm run build && chmod -R a+rX dist

FROM --platform=$BUILDPLATFORM node:22-alpine AS api-build
WORKDIR /app
COPY apps/api/package.json apps/api/package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --ignore-scripts --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/nest-cli.json ./
COPY apps/api/src ./src
RUN npm run build

FROM node:22-alpine AS prod-deps
WORKDIR /app
# better-sqlite3 原生模块：无 musl 预编译包时源码编译兜底
RUN apk add --no-cache python3 make g++
COPY apps/api/package.json apps/api/package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --omit=dev --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=2027 PUBLIC_DIR=/app/public DATA_DIR=/data UPLOAD_DIR=/data/uploads TZ=Asia/Shanghai
WORKDIR /app
# TZ=Asia/Shanghai 靠 Node 内置 ICU 生效（alpine 无 tzdata 包，勿 apk add）
# 内嵌 Redis（docker run 单容器用）：直接拷官方 redis 镜像二进制（依赖 libssl3，
# node:alpine 自带），不走 apk，构建不依赖 Alpine 仓库网络
COPY --from=redis:7-alpine /usr/local/bin/redis-server /usr/local/bin/redis-cli /usr/local/bin/
# better-sqlite3 原生模块运行时依赖 libstdc++/libgcc（从编译阶段拷，不走 apk）
COPY --from=prod-deps /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/
RUN addgroup -S app && adduser -S app -G app \
 && mkdir -p /data/uploads/avatars /data/uploads/wallpapers /app/uploads \
 && chown -R app:app /data /app/uploads
COPY --from=prod-deps --chown=app:app /app/node_modules ./node_modules
COPY --from=api-build --chown=app:app /app/dist ./dist
COPY --from=web-build --chown=app:app /web/dist ./public
# Agent 反连脚本（GET /api/agent/geeknav-agent.py 下载，与服务端同版本）
# 源目录权限 2770，容器以宿主 uid 运行读不了，必须 a+rX（同 web dist 处理）
COPY --chown=app:app apps/api/agent ./agent
# GeekNav Skill 公开下载源（GET /api/downloads/geeknav-skill.zip 现打包，不含密钥）
COPY --chown=app:app skills/geeknav ./skills/geeknav
COPY --from=agent-build --chown=app:app /out ./agent-bin
RUN chmod -R a+rX /app/agent /app/agent-bin /app/skills
COPY --chown=app:app apps/api/package.json ./
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
# 不设 USER：entrypoint 以 root 修正 /data 卷属主后 su 降权到 app；
# compose 指定 user 时 entrypoint 直接以该用户运行（见 docker-entrypoint.sh）
VOLUME ["/data"]
EXPOSE 2027
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:2027/api/health || exit 1
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
