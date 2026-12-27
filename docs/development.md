# 本地开发

Node.js 20+。默认 SQLite + 内置 Redis 零配置；需要 MySQL/外部 Redis 时复制 `.env.example` 为 `.env` 填写。

```bash
npm --prefix apps/api ci
npm --prefix apps/web-react ci
npm run dev:api    # NestJS，默认 :2027（PORT 可调）
npm run dev:web    # Vite 开发服务器，/api 代理到后端
```

| 命令 | 说明 |
|---|---|
| `npm test` | 后端 Jest 单测（`apps/api/test`） |
| `npm run typecheck` | 前端 TypeScript 检查 |
| `npm run build` | 前后端生产构建 |
| `npm --prefix apps/api run migration:run` | 手动执行 migration（构建后） |
| `npm --prefix apps/web-react run mock-api` | 前端假 API（无后端联调 UI） |

前端验证脚本在 `apps/web-react/scripts/verify-*.mjs`（Playwright），`BASE=http://localhost:3002` 指定目标站点后逐个运行。

约定见 [CONTRIBUTING.md](../CONTRIBUTING.md)。新增环境变量必须同步 `.env.example` 与 [deployment.md](deployment.md)。
