# 参与开发

感谢关注 GeekNav。项目已开源，仓库 [imkkaCN/geek_nav](https://github.com/imkkaCN/geek_nav)，许可为 [Apache License 2.0](LICENSE)（第三方组件保留各自许可，见 [NOTICE](NOTICE) 与 README 致谢，其中 Animate UI 衍生组件另受 Commons Clause 约束）。欢迎 Issue 与 Pull Request；较大改动建议先开 Issue 沟通方向，避免白做。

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

1. **一个产品一个应用容器**：前端静态、`/uploads`、API 同容器同端口；默认 SQLite + 内置 Redis，MySQL/外部 Redis 可选。零配置可跑是底线，新增配置优先放站点管理后台（密钥加密存储、脱敏回显），环境变量只留部署级覆盖。
2. **数据库**：只用 TypeORM migration 改表，禁止 `DB_SYNCHRONIZE=true` 上生产；新表/新列写中文注释，查询字段建复合索引；图片落磁盘，数据库只存链接。
3. **前端三层 UI**：shadcn/ui 基座 → Animate UI 只加动效 → Cult UI 特色组件；一套 token、深/浅色、无障碍（焦点、aria、键盘）齐全；能用 UI 库组件就不手搓原生控件。黑/白/灰为主色，其他颜色只作辅助；图标用彩色。
4. **液态玻璃与动效**：性能优先于效果。玻璃折射只给关键面（搜索、顶栏、弹框、设置、分段），卡片用弱玻璃（淡亮边、小模糊，hover 增强）；折射层只挂可见区、离屏卸载。Chromium 用库版折射，Safari/Firefox 必须有手搓降级版且效果接近；深/浅主题都要验（浅色浅灰玻璃、深色深灰玻璃）。动画只动 `transform`/`opacity`，尊重 `prefers-reduced-motion`；掉帧的效果直接砍，不要硬上。
5. **壁纸与预设**：壁纸（极光/复古像素/流光/波浪/山峦/纯色色盘/自定义上传）动画用 `transform` 平移，滚动或页面隐藏时暂停；访客自定义壁纸只存本机浏览器、不入库，登录后才同步。模式预设（纯享导航/导航+内容/全功能）是一键批量开关，不得锁死用户后续手动调整。新增壁纸/预设同步后端白名单与 9 种语言文案。
6. **权限模型**：公共资源访客可见、用户只能隐藏；私有资源按用户隔离；非管理员不能创建公共内容、不能提权。新增接口必须做归属校验（他人资源统一 404）。
7. **密钥与私有内容**：凭据 AES-256-GCM 加密存储、永不回显；`.env`、token、私钥不进仓库、不进日志、不进截图。**私有内容一律不进仓库**：个人域名、内网 IP/网段、统计/分析 ID、邮箱、账号名、个人书签/数据、家庭拓扑细节都不得硬编码；功能需要的改成可配置、默认关闭，文档用占位符。提交前扫一遍 diff，确认干净再推。
8. **Agent**：反连（WebSocket）默认，SSH 备选；能力分级（监控默认开，Docker 读/写/终端默认关）；安装命令只含直连地址，不含内网地址。
9. **注释**：解释「为什么」与边界条件，不复述代码；模块入口、协议、安全门控处必须有注释；第三方组件保留来源与许可标注。提交信息与 PR 标题不点名其他项目，致谢只写 README。
10. **文案**：界面文案精简；新增文案同步 9 种语言（简体中文、English、日本語、한국어、Español、Français、Deutsch、Português、Русский，无繁体中文）；不写无依据的功能承诺。

## 分支与发布

日常集成走 `develop`：功能/修复分支从 `develop` 切、合并回 `develop`，`develop` 自动构建 `:dev` 镜像供测试环境验证。正式版由维护者决定发布时机：验证通过后合并 `main` 并打版本标签 `vX.Y.Z`，Actions 自动构建 GHCR 镜像与 GitHub Release。不要直接向 `main` 提交功能代码。详见 [docs/branching-and-release.md](docs/branching-and-release.md)。

## 提交前检查

```bash
npm test               # apps/api Jest
npm run typecheck      # 前端 TypeScript
npm run build          # 前后端构建
```

- 涉及 UI：桌面 + 移动（390px）、深/浅色各看一遍，无横向滚动、无溢出；玻璃/动效改动另测 Safari 降级版与滚动帧率。
- 涉及登录/权限/Agent：补对应单测（`apps/api/test/*.spec.ts`）；新增 migration 同步守卫测试的表/实体清单。
- 私有内容扫描：diff 里无个人域名、内网 IP、统计 ID、邮箱、token 与个人数据。
- 提交信息：一行说清做了什么，如 `fix: 文件夹内标题字号调小`。

## 作者

imkkaCN · [GitHub](https://github.com/imkkaCN) · [作者主页](https://imkka.cn)
