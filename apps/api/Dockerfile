# 多阶段：build 装 devDeps 编译，prod-deps 只装生产依赖，runtime 只带 prod deps + dist
# （不用 npm prune --omit=dev：.12 上实测 prune 要 ~273s，单独 npm ci --omit=dev 快得多）
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# 构建机直连 npmjs 不稳时可传 --build-arg NPM_REGISTRY=https://registry.npmmirror.com（staging compose 默认如此）
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --omit=dev --no-audit --no-fund --registry=$NPM_REGISTRY --fetch-retries=3 --fetch-timeout=120000

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=prod-deps --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app package.json ./
USER app
EXPOSE 3012
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3012/api/health || exit 1
CMD ["node", "dist/main.js"]
