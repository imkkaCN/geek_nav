# @geeknav/api

GeekNav 后端：NestJS 11 + TypeORM（MySQL 5.7+）+ Redis。同进程 serve 前端静态、`​/uploads` 图片与 `/api`，终端 WebSocket 同进程透传（见 `src/main.ts`）。

```bash
npm ci
npm run start:dev   # 开发（watch）
npm run build       # 构建到 dist/
npm test            # Jest 单测（test/*.spec.ts）
```

模块划分见 [../../docs/architecture.md](../../docs/architecture.md)；环境变量见根目录 `.env.example` 与 [../../docs/deployment.md](../../docs/deployment.md)。

约定：

- 改表只用 `src/database/migrations/` 的 migration，新表/新列写中文注释、查询字段建复合索引。
- 接口做归属校验（他人资源统一 404）；凭据加密存储、永不回显。
- Agent 脚本在 `agent/geeknav-agent.py`（Python 标准库单文件），Go 版在 `agent-go/`；旧 `hn-agent` 路径保留兼容。
