# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [0.6.5] - 2026-12-31

### 修复
- 功能引导欢迎卡出现即记已看：直接关页面、不点跳过也不再重复弹出（此前只有跳过/走完才记，会每天弹）。登录用户同步账号标记，换设备/换浏览器以账号为准不重复引导；设置里重新查看入口保留。

### English
- The first-run tour welcome card now marks itself seen as soon as it appears, so closing the page without skipping no longer brings it back every day. Signed-in users sync the flag to their account, so other devices/browsers won't repeat the tour; replay from Settings still works.

## [0.6.4] - 2026-12-31

### 变更
- SSH 凭据保存可由部署环境关闭（`SSH_CREDENTIALS_ENABLED`，默认开启，Docker 版功能不变）；飞牛 fnOS 版固定关闭：不保存 SSH 密码、不支持私钥登录、不自动登录，每次手工输入短期密码，长期监控/Docker 请用 Agent 反连。Docker TCP+TLS 客户端私钥同样不保存。

### English
- SSH credential storage can now be disabled by the deployment environment (`SSH_CREDENTIALS_ENABLED`, on by default; Docker deployments unchanged). The fnOS build keeps it off: no saved SSH passwords, no private-key login, no auto-login; enter a short-lived password manually each time, or use the Agent for long-term monitoring/Docker. Docker TCP+TLS client private keys are likewise not stored.

## [0.6.3] - 2026-12-30

### 修复
- 宽松/紧凑布局单链接卡片去掉外边框，与文件夹卡一致（无填充、无阴影、无玻璃折射，悬停也不出框）。

### 新增
- Docker 镜像多架构构建真正落地：dev 与 release 镜像同时构建 linux/amd64 + linux/arm64，arm64 设备拉同一 tag 自动匹配。
- 飞牛 fnOS 应用介绍最终版：个人工作台综合面板开头、功能详细分段，开源仓库与在线演示链接可点击，含交流群。

### English
- Fixed the border on single link cards in Relaxed/Compact layouts to match folder cards (no fill, shadow, or glass refraction, including on hover).
- Multi-arch Docker images now actually build for linux/amd64 + linux/arm64 in both dev and release workflows.
- Final fnOS store description with clickable repository/demo links.

## [0.6.2] - 2026-12-30

### 新增
- 飞牛 fnOS 原生版（非 Docker）：应用中心统一网关入口 + 直连 NAS_IP:端口双入口，安装向导可设置管理员邮箱/密码、访问端口与开放注册（默认关）；Agent/Skill 安装命令默认直连地址，可切换外网域名。
- Docker 镜像多架构（amd64 + arm64）；各版本说明区分 Docker/fpk/spk/ipk（spk/ipk 未提供，文档明示）。
- Docker 写操作与终端改管理员设置开关（管理后台 → 站点设置 → 运维功能，默认关，保存立即生效），不再需要改环境变量重启；旧环境变量仅作首次初始值。

### 修复
- 子路径部署（飞牛网关）路由、资源与 Service Worker 路径适配；iframe 嵌入安全头适配。
- 文件夹视图单链接卡片去掉外边框。

### English
- Native fnOS package (no Docker): app-center gateway entry plus direct NAS_IP:port access, install wizard for admin account, port, and registration (off by default); Agent/Skill install commands default to the direct address with an external-domain option.
- Docker write operations and terminal are now admin settings toggles (Admin → Site settings → Ops, off by default, effective immediately) instead of environment variables; legacy env vars only seed the initial value.
- Fixed sub-path routing/assets/service-worker paths, iframe security headers, and the folder-view link card border.

## [0.6.1] - 2026-12-30

### 修复
- 手机端个人中心菜单改顶部横向滚动条，AI 接入菜单同规则；随后简化为简单点击+正常滚动（去掉按压拖动），菜单尺寸缩小，管理员子菜单可点开展开。
- 个人中心页头去掉边框底色；手机抽屉菜单按压效果。
- 首页分组名显示不全修复；分组上传图标手机端正常显示，标题不被编辑工具条遮挡；删除分组按钮圆角统一。
- 手机端宽松布局改 PC 样式一行 2 卡，紧凑一行 4 卡加密，不再稀疏。
- README/docs 同步 v0.6.0 新功能与新版截图。

### English
- Mobile profile menu moved to a top horizontal bar (same for AI Access), simplified to tap + scroll without press-drag; smaller menu, expandable admin submenu.
- Fixed truncated group names, group icon hidden on mobile, and square delete-group button.
- Mobile Relaxed layout: 2 cards per row like desktop; Compact: 4 per row, denser.
- README/docs updated for v0.6.0 features and screenshots.

## [0.6.0] - 2026-12-30

### 新增
- UI v2 全面改版：首页从落地页改成工具台，一行问候（时间/天气/一言）、玻璃搜索居中、置顶/最近/最常合并一行；文件夹四档布局（宽松/紧凑/列表/文件夹），彩色图标，文件夹从卡片放大打开。
- 液态玻璃：搜索、菜单、弹框、设置等关键面折射玻璃效果，卡片弱玻璃，深浅主题适配；设置里可一键关闭（关后全站实底、无模糊）；Safari/Firefox 自动降级手搓玻璃。顶栏菜单/分段控件/个人中心菜单支持按压拖动气泡。
- 首次功能引导：13 步聚焦高亮走完全站功能，无数据/未登录页面用前端演示数据，不写库。
- 壁纸：极光/复古像素（8 色）/流光/波浪/山峦/晚霞/海洋/网格/纯色（色板+色盘）/自定义上传，访客上传只存本浏览器，登录后同步；卡片半透模糊适配壁纸。
- 模式预设：纯享导航 / 导航+内容 / 全功能一键切换功能菜单；搜索可隐藏，菜单栏可自动隐藏（内容同步移动无空白）。
- 登录配置后台化：统一账号（OIDC）/Google/GitHub/SMTP/Resend/开放注册全部在管理后台配置，密钥加密存储只回掩码，环境变量可选覆盖锁定；登录改弹框选方式（不再直跳统一账号），显示名称可自定义；零配置单容器部署不变，文档只留最简 Compose。
- 管理员区拆分：站点设置/登录配置/邮件配置/用户管理/操作审计五页，排版统一。
- PWA：可安装到桌面/主屏，设置里有安装入口，iOS 给添加到主屏幕引导；离线只缓存静态壳，API 不缓存。
- 待办到期通知：可选到期时/提前 10 分钟/1 小时/1 天提醒，经告警通道发送，只发一次。
- 证书有效期检查：HTTP/SSL 服务显示 SSL 剩余天数（裸域名跳转 HTTPS 也读），一天查一次，快过期变色并告警；状态页同步显示。
- 搜索支持搜文件夹；知识库编辑器粘贴/拖拽图片自动上传插入；分类下拉选历史、标签回车成芯片。
- 账号安全：本地账号可绑定/换绑邮箱（验证码）；唯一登录方式的 Passkey 禁止删除；Passkey 报错中文提示；登录限流提示剩余尝试次数。
- 复制按钮动画反馈（不再弹提示框）；全局细滚动条；提示框顶部居中；监控数据保留改时间轴图示；语言跟随系统修复、9 语言文案补齐。

### English
- UI v2 redesign: tool-style home, one-line greeting, glass search, four folder layouts (Relaxed/Compact/List/Folders), colorful icons.
- Liquid glass on key surfaces with a settings toggle; Safari/Firefox auto-fallback; press-drag bubbles on menus and segmented controls.
- First-visit 13-step guided tour with front-end demo data.
- Wallpapers: aurora, retro pixels (8 colors), rays, waves, peaks, sunset, ocean, grid, solid color picker, custom upload (guests keep it in-browser).
- Mode presets (Nav only / Nav + content / Full), hideable search, auto-hide menu bar.
- Login config in admin panel: OIDC/Google/GitHub/SMTP/Resend/registration, encrypted secrets, env override optional; login modal lets users pick a method.
- Admin split into Site/Login/Mail/Users/Audit pages. PWA install support with iOS home-screen guide.
- Todo due reminders via alert channels; SSL certificate expiry display with daily checks and alerts.
- Folder search, paste/drag images into knowledge base, category/tag pickers, email binding, sole-Passkey delete protection, login rate-limit hints.

## [0.5.0] - 2026-12-28

### 新增
- 内置 AI 助手（AI 接入 → AI 助手）：自填 OpenAI 兼容模型 Key（豆包火山方舟/DeepSeek/硅基流动/Gemini/OpenRouter/自定义预设，Key 用 `MASTER_KEY` 加密保存、只回掩码），站内对话读写书签/提示词/Skill/待办/知识库五类内容；写操作先出确认卡，确认后才写入并自动存写前快照，服务器/Docker/终端等无工具、碰不到。
- 粘贴导入（AI 接入 → 粘贴导入）：豆包等聊天 AI 装不了 Skill 也能用——复制话术让它把内容整理成固定格式，复制回来粘贴预览、确认导入，免费不用令牌；解析容错 JSON 代码块/裸 JSON/Markdown 链接列表/SKILL.md。
- Skill 开源导入/导出/更新：粘贴 SKILL.md、GitHub 链接、zip 三种导入，保留来源与许可证；有来源的 Skill 可检查更新、看差异预览、确认更新（本地改过强提醒可另存），批量检查全部更新；导出 SKILL.md/zip。
- Skill/提示词详情页：点卡片查看（Markdown 友好渲染、复制、导出、来源、检查更新），不用进编辑；待办卡片展开查看备注/截止/状态。
- 知识库：备忘升级为知识库，分类树（多层）、标签、Markdown 详情/编辑预览、服务端搜索，条目强制私有。
- AI 接入（顶栏按钮一站式弹窗）：API 令牌按知识库/书签/提示词/Skill/待办五类勾选读/写范围（服务器相关永远不开放）；一键复制完整 API 文档+使用指令（刚创建令牌时带真实令牌与站点地址，粘贴给任何 AI 工具即可用）；下载 GeekNav Skill 或复制一句话让 AI 自己装；把一堆链接/待办/文档丢给 AI 说「整理放进 nav」即可批量归位。
- 安全兜底（五类资源）：批量导入/排序/删除前自动保存写前快照（保留最近 20 份，`SNAPSHOT_KEEP` 可调），界面「AI 接入 → 快照与恢复」一键恢复（恢复前再自动存当前状态；恢复/删快照只有登录会话能操作，令牌无权）；批量导入支持幂等键（`Idempotency-Key` 头或 `batch_id`），断网重试不重复创建；批量导入事务化，中途失败全回滚。
- 注册入口恢复；书签批量导入支持文件夹路径自动建、空文件夹保留、去重规则明确。
- 统计脚本改为可配置（`ANALYTICS_SCRIPT_URL` + `ANALYTICS_WEBSITE_ID`），默认关闭。
- Skill 整包源码：GitHub/zip 导入保留 scripts/references/assets 等全部文件，详情页文件树看源码（行号/复制/语言识别），导出整包 zip，检查更新对比整包文件哈希；令牌 API 与 `geeknav.py sync-skills` 可把本地已装 Skill 整包同步，手动新建/编辑也能上传文件夹/zip/逐个加文件。单文件 ≤512KB、整包 ≤5MB、≤200 文件，超限跳过并提示，二进制只记录。
- 首页文件夹视图拖拽编辑（书签换文件夹/排序、文件夹排序/拖入，移动端移动菜单兜底）；单个书签表单可选所属文件夹；文件夹编辑去掉自定义图标字段。
- 书签分类两层对齐：话术/API 文档明确第一层放 group 分组、folderPath 为分组内文件夹；粘贴导入预览按「分组 > 文件夹」展示，旧格式可开关把第一层当分组；文件夹右键可「转为分组」救已导入的错层级。
- 内置助手更主动：默认直接干活出确认卡（合理默认、不连环提问、不给 ABC 方案），知名站点官网可生成 URL、不确定标「待核实」，大批量分批，确认卡汇总分组/文件夹/条数并抽查网址可达性。

- 多语言全面补齐：9 种界面语言（简体中文/English/日本語/한국어/Español/Français/Deutsch/Português/Русский）覆盖 AI 接入、助手、粘贴导入、Skill 整包等全部新页面，字典按语言懒加载、缺失回退英文；复制话术按界面语言生成；后端错误带错误码与英文消息，前端按语言映射。
- AI 接入弹窗苹果智能风彩色流光边框动画（打开光晕扩散、常驻缓慢流动，`prefers-reduced-motion` 时静态彩边）；使用指南三卡并列标清适合谁；Skill 安装页令牌引导（先创建令牌再复制含令牌一句话，占位符版明确标注）。

### 修复
- Skill 从 GitHub 仓库链接导入误报「没找到这个仓库」：安全拉取的 DNS 钉住回调与 Node 新版 autoSelectFamily 不兼容（`Invalid IP address: undefined`），且 API 限流/断网被吞成仓库不存在。现区分仓库不存在/限流/网络不通，限流或断网自动改走整仓 zip 下载解析；导入拉取尊重 `HTTPS_PROXY` 代理（仅 GitHub 域名），可选 `GITHUB_TOKEN` 提高 API 额度。
- 个人中心改密码/昵称/简介输入失焦（每输一个字要重点一次）。
- CSP 拦截主题初始化脚本与统计脚本的控制台报错。
- 首页搜索结果不再截断 8 条：全部命中在原高度内滚动查看，底部网页搜索行固定不随滚动，键盘上下选择自动滚到选中行。
- 清理仓库私有痕迹：示例域名/令牌全部占位符，种子数据去除个人站点。

- 文件夹多层嵌套：子文件夹可继续建子文件夹（上限 10 层），空文件夹保留显示；主页可切换宫格/文件夹视图，文件夹视图为竖排列表、行内展开嵌套，搜索带完整路径，书签/备份导入导出按真实层级（含空文件夹）。解散只删本层，子文件夹提升到上一层、链接保留。
- 书签/备份导入改批量接口分片落库（约 100 条/片）并显示真实进度条，541 条书签由 700+ 请求降为约 6 个。
- 链接只验 URL 格式不探活：localhost、内网 IP、无后缀主机名（如 `http://localhost:8080/...`）可正常导入与保存。

## [0.4.0] - 2026-12-28

- 正式开源：仓库公开，Apache-2.0 + NOTICE。
- 页脚服务状态徽章文字跟随页脚颜色，只有状态点动画变色。
- 状态页顶部卡片居中；账号资料全站统一。

## [0.3.0] - 2026-12-27

- OIDC 单点登录（本地登录保留，配置后直跳 IdP）、原生账户中心。
- 公开服务状态页与状态徽章（`/status/<slug>`，博客可嵌入）。
- 搜索弹窗体验、首页区块显隐、全局切换按钮样式优化。
- compose 改单容器 `geeknav`（内嵌 Redis）；README 精简，九语言移入 `docs/readme/`，补移动端截图、鉴权说明与效果站点链接。

## [0.2.1] - 2026-12-26

- compose 精简到 22 行，复制即用；无 `.env` 可运行，端口内外默认 `2027`。
- README logo 与截图换站点原文件。

## [0.2.0]

- 一键安装零配置部署：`install.sh` / Docker Compose / `docker run`；默认 SQLite + 内置 Redis，可选外部 MySQL 与外部 Redis。
- 管理员邮箱+密码登录，未配自动生成并打印日志；首启种子常用网站 16 文件夹 / 225 站。

## [0.1.0] - 2026-12-26

首个发布版：导航（分组/文件夹、双地址、书签导入、公共/私有隔离）、Docker 管理与监控、Agent 反连/SSH、提示词/Skill/备忘/待办、邮箱验证码/Google/GitHub/Passkey 登录、9 种界面语言。
