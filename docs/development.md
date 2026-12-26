# 本地开发

## 环境

Node.js 20+、MySQL 5.7+、Redis。复制 `.env.example` 为 `.env` 并填本地实例（独立库/账号）。

```bash
npm --prefix apps/api ci
npm --prefix apps/web-react ci
npm run dev:api    # NestJS，默认 :2027（PORT 可调）
npm run dev:web    # Vite 开发服务器，/api 代理到后端
```

## 常用命令

| 命令 | 说明 |
|---|---|
| `npm test` | 后端 Jest 单测（`apps/api/test`） |
| `npm run typecheck` | 前端 TypeScript 检查 |
| `npm run build` | 前后端生产构建 |
| `npm --prefix apps/api run migration:run` | 手动执行 migration（构建后） |
| `npm --prefix apps/web-react run mock-api` | 前端假 API（无后端联调 UI） |

前端验证脚本在 `apps/web-react/scripts/verify-*.mjs`（Playwright），以 `BASE=http://localhost:3002` 指定目标站点后逐个运行。

## 约定

见 [CONTRIBUTING.md](../CONTRIBUTING.md)：三层 UI、migration 改表、权限隔离、密钥不进仓、文案同步 9 语言。
新增环境变量必须同步 `.env.example` 与 [deployment.md](deployment.md)。
