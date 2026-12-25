# GeekNav 单容器（DB/Redis 用外部现有实例）。
# 一个进程同端口：前端静态 public/ + 上传图片 /uploads（volume）+ Nest API /api，
# 终端 WebSocket 同进程透传。MySQL/Redis 不在本容器，连外部 MySQL/Redis 实例。
# 构建上下文 = 仓库根（apps/api + apps/web-react）。
#
# 前端：apps/web-react（React）。

# Agent 静态二进制（无 python3 机器用）：Go 交叉编译 amd64/arm64/arm，零依赖
FROM golang:1.23-alpine AS agent-build
WORKDIR /agent
COPY apps/api/agent-go/go.mod apps/api/agent-go/main.go ./
RUN for arch in amd64 arm64 arm; do \
      CGO_ENABLED=0 GOOS=linux GOARCH=$arch go build -trimpath -ldflags '-s -w' -o /out/geeknav-agent-linux-$arch . || exit 1; \
    done && ls -lh /out

FROM node:22-alpine AS web-build
WORKDIR /web
COPY apps/web-react/package.json apps/web-react/package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000
COPY apps/web-react/tsconfig.json apps/web-react/vite.config.ts apps/web-react/index.html ./
COPY apps/web-react/public ./public
COPY apps/web-react/src ./src
# 同源 /api；显式关 mock，绝不把预览假数据打进包
ENV VITE_API_BASE=/api VITE_USE_MOCK=0
RUN npm run build && chmod -R a+rX dist

FROM node:22-alpine AS api-build
WORKDIR /app
COPY apps/api/package.json apps/api/package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/nest-cli.json ./
COPY apps/api/src ./src
RUN npm run build

FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY apps/api/package.json apps/api/package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --omit=dev --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3014 PUBLIC_DIR=/app/public UPLOAD_DIR=/app/uploads TZ=Asia/Shanghai
WORKDIR /app
# TZ=Asia/Shanghai 靠 Node 内置 ICU 生效（alpine 无 tzdata 包，勿 apk add）
RUN addgroup -S app && adduser -S app -G app && mkdir -p /app/uploads/avatars /app/uploads/wallpapers && chown -R app:app /app/uploads
COPY --from=prod-deps --chown=app:app /app/node_modules ./node_modules
COPY --from=api-build --chown=app:app /app/dist ./dist
COPY --from=web-build --chown=app:app /web/dist ./public
# Agent 反连脚本（GET /api/agent/geeknav-agent.py 下载，与服务端同版本）
# 源目录权限 2770，容器以宿主 uid 运行读不了，必须 a+rX（同 web dist 处理）
COPY --chown=app:app apps/api/agent ./agent
COPY --from=agent-build --chown=app:app /out ./agent-bin
RUN chmod -R a+rX /app/agent /app/agent-bin
COPY --chown=app:app apps/api/package.json ./
USER app
EXPOSE 3014
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:3014/api/health || exit 1
CMD ["node", "dist/main.js"]
