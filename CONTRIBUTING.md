# 参与开发

感谢关注 GeekNav。项目暂未正式开源发布，仓库与许可确定前，请先通过 Issue 沟通再提交较大改动。

## 开发环境

- Node.js 20+（生产镜像使用 Node 22）
- 默认 SQLite + 内置 Redis 零配置；MySQL 5.7+ / 外部 Redis 可选（独立库/账号，见 [docs/deployment.md](docs/deployment.md)）
- Docker / Docker Compose（部署与 Agent 容器版验证）

```bash
cp .env.example .env   # 可选：切 MySQL / 外部 Redis 时才需要
npm --prefix apps/api ci && npm --prefix apps/web-react ci
npm run dev:api        # NestJS API
npm run dev:web        # Vite 前端
```

## 开发规范

1. **一个产品一个应用容器**：前端静态、`/uploads`、API 同容器同端口；默认 SQLite + 内置 Redis，MySQL/外部 Redis 可选。
2. **数据库**：只用 TypeORM migration 改表，禁止 `DB_SYNCHRONIZE=true` 上生产；新表/新列写中文注释，查询字段建复合索引；图片落磁盘，数据库只存链接。
3. **前端三层 UI**：shadcn/ui 基座 → Animate UI 只加动效 → Cult UI 特色组件；一套 token、深/浅色、无障碍（焦点、aria、键盘）齐全；能用 UI 库组件就不手搓原生控件。
4. **权限模型**：公共资源访客可见、用户只能隐藏；私有资源按用户隔离；非管理员不能创建公共内容、不能提权。新增接口必须做归属校验（他人资源统一 404）。
5. **密钥**：凭据 AES-256-GCM 加密存储、永不回显；`.env`、token、私钥不进仓库、不进日志、不进截图。
6. **Agent**：反连（WebSocket）默认，SSH 备选；能力分级（监控默认开，Docker 读/写/终端默认关）；安装命令只含直连地址，不含内网地址。
7. **注释**：解释「为什么」与边界条件，不复述代码；模块入口、协议、安全门控处必须有注释；第三方组件保留来源与许可标注。
8. **文案**：界面文案精简；新增文案同步 9 种语言（无繁体中文）；不写无依据的功能承诺。

## 分支与发布

长期分支 `main`（稳定版）与 `develop`（集成）；功能走 `feature/*`、修复走 `fix/*`、发版走 `release/*`、线上紧急修复走 `hotfix/*`。详见 [docs/branching-and-release.md](docs/branching-and-release.md)。

## 提交前检查

```bash
npm test               # apps/api Jest
npm run typecheck      # 前端 TypeScript
npm run build          # 前后端构建
```

- 涉及 UI：桌面 + 移动（390px）、深/浅色各看一遍，无横向滚动、无溢出。
- 涉及登录/权限/Agent：补对应单测（`apps/api/test/*.spec.ts`）。
- 提交信息：一行说清做了什么，如 `fix: 文件夹内标题字号调小`。

## 作者

imkkaCN · [GitHub](https://github.com/imkkaCN) · [作者主页](https://hexkk.com)
