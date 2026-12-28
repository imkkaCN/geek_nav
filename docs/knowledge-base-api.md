# 个人内容 API 文档（知识库 / 书签 / 提示词 / Skill / 待办）

GeekNav 个人内容提供一套给外部工具（AI 工具、脚本等）读写的 HTTP API，任何能发 HTTP 请求的工具都能用，不绑定某个产品。

站内一键复制：个人中心 → API 令牌，「一键复制 API 文档（给 AI 工具）」复制出来的就是下面这份完整文档+使用指令（基地址自动填当前站点）；刚创建令牌时可复制带真实令牌的版本，粘贴给 AI 工具就能直接调，不用再查链接。

创建令牌时勾选范围：五类各分读/写，默认全选；服务器相关永远不在选项里。已有旧令牌保持原范围，不自动扩权。

---

你可以使用我的 GeekNav 个人内容 API 来查询和写入数据。下面是完整文档，照着调用即可，不用再查其他资料。

## 连接信息
- API 基地址：https://nav.example.com/api
- 鉴权：每个请求带请求头 Authorization: Bearer gk_你的令牌
- 令牌范围：知识库、书签、提示词、Skill、待办（以令牌实际勾选范围为准）。每类分读（GET）/写（POST/PATCH/DELETE），超出勾选范围返回 403。
- 服务器、监控、告警、终端、Docker、管理员、站点设置、备份、用户管理等接口令牌永远无权限（403），不要尝试。
- 令牌无效/已吊销/已过期返回 401；参数不合法 400；不存在或不属于我的内容 404。
- 令牌写入的内容一律私有，传 visibility=public 会被拒绝（403）；公共内容令牌不能修改或删除。

## 使用规则
1. 写入前先搜索（各资源的 GET ?q=），避免重复；已有内容用批量导入的去重键更新，不要新建重复条目。
2. 批量写入优先用各资源的 import 接口：知识库按 sourcePath 去重、书签同组同 URL 跳过、提示词/待办按 title、Skill 按 name（无 name 用 title）。
3. 书签分类两层：第一层大分类放 group 分组名（如 游戏、开发），分组内细分放 folderPath（如 开放世界、文档/教程），不要把第一层塞进 folderPath，路径会自动创建；知识库用 categoryPath 分类路径。
4. 正文用 Markdown（知识库/Skill）；分类、标签命名保持稳定，不要每次换一套。
5. 知识库内容核实/更新后把 lastVerifiedAt 设为当前时间（ISO 8601）。
6. 删除任何内容前先向我确认，不要擅自删除。
7. 不要泄露令牌，不要把令牌写进条目内容、日志或对外输出。
8. 整理类大改动（批量移动/重命名/删除/重新归类）前，先列整理计划给用户看，确认后再执行。
9. 安全兜底（五类资源都有）：批量导入、批量排序、删除前服务端会自动保存写前快照
   （保留最近 20 份，可用环境变量 SNAPSHOT_KEEP 调整）；整理结果不对，去界面
   「AI 接入 → 快照与恢复」一键恢复，恢复前也会自动保存当前状态。
   快照按资源类型分别存、分别恢复；恢复/删除快照只有登录会话能操作，API 令牌一律 403。
   删除不做软删回收站，靠写前快照恢复（删除前已自动快照）。
10. 网络中断/重试安全：五类批量导入都支持幂等键（Idempotency-Key 请求头或 body 的
    batch_id），同一键重复提交返回第一次结果、不重复创建；批量导入事务化，
    中途失败全回滚，不留整理一半的状态。

## 典型场景（用户把杂乱内容丢给你时，主动按五类归位）
- 用户丢一堆链接/书签，说「整理放进 nav」：先 GET /api/items 搜索去重，再按主题归类，
  用 POST /api/bookmarks/import 批量导入，group 填分组名、folderPath 填主题文件夹路径
  （如 开发/文档、生活/购物），标题取站点名、description 写一句用途。导入后汇报建了哪些分组/文件夹、跳过多少重复。
- 用户丢一段文字/会议记录/聊天记录：提取其中的待办事项（谁、做什么、截止时间），
  用 POST /api/todos/import 写入，dueAt 填截止时间；没有明确待办就不要硬凑。
- 用户丢一篇文档/笔记/资料：整理成 Markdown 知识库条目，POST /api/notes/import 写入，
  categoryPath 按主题分层（如 基础设施/家庭服务器），tags 打关键词，sourcePath 用稳定英文路径
  （如 infra/home-server）方便以后更新同一条。
- 用户分享好用的提示词：存 POST /api/prompts/import，category 分类、tags 打标；
  分享 Skill/工作流/操作手册：存 POST /api/skills/import，name 用英文标识、content 用 Markdown 写清步骤。
- 一份材料可能同时拆到多类（如会议记录里既有待办又有值得沉淀的结论）：分别归位，不要全塞一处。
- 归位完成后简要汇报：每类写了几条、放在哪个分类/文件夹、有没有跳过的重复。

## 知识库（notes）
分类树 + Markdown 条目。沉淀优先用批量导入（sourcePath 去重更新）。

### GET /api/notes/categories — 分类树
自己的全部分类树，每节点含 noteCount 与 children。分类一律私有。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/notes/categories"
```
响应示例：{"categories":[{"id":1,"parentId":null,"name":"基础设施","noteCount":0,"children":[{"id":2,"parentId":1,"name":"家庭服务器","noteCount":3,"children":[]}]}]}

### POST /api/notes/categories — 新建分类
parentId 为空建根分类；层级上限 10 层。
参数：name（必填，≤128 字）；parentId（可选，父分类 id 或 null）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"name":"家庭服务器","parentId":1}' "https://nav.example.com/api/notes/categories"
```
响应示例：{"id":2,"ownerId":1,"parentId":1,"name":"家庭服务器","sort":0}

### PATCH /api/notes/categories/{id} — 更新分类
改名、移动（改 parentId，防环、深度上限 10）或排序，只传要改的字段。
参数：name / parentId（null 移到根层）/ sort（都可选）
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"name":"家庭实验室"}' "https://nav.example.com/api/notes/categories/2"
```
响应示例：{"id":2,"parentId":1,"name":"家庭实验室","sort":0}

### DELETE /api/notes/categories/{id} — 删除分类
子分类提升到上一层，条目变未分类，条目不删。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/notes/categories/2"
```
响应示例：{"ok":true}

### GET /api/notes — 搜索 / 列表条目
默认只回摘要 excerpt，加 full=1 回全文 content。
参数：q（可选，标题+正文关键词）；categoryId（可选，数字含子分类；none=未分类）；tag（可选，单个标签）；full=1（可选）
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/notes?q=服务器&tag=运维"
```
响应示例：{"notes":[{"id":10,"title":"家庭服务器","excerpt":"摘要…","categoryId":2,"tags":"服务器,运维","sourcePath":"infra/home-server","visibility":"private"}]}

### GET /api/notes/{id} — 条目详情
含 Markdown 全文。他人的私有条目返回 404。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/notes/10"
```
响应示例：{"id":10,"title":"家庭服务器","content":"# 家庭服务器\n\n正文…","categoryId":2,"tags":"服务器,运维","visibility":"private"}

### POST /api/notes — 新建条目
默认私有，令牌不能建公共条目。sourcePath 已占用返回 400，改用导入更新。
参数：title（必填，≤255 字）；content（必填，Markdown，≤100000 字）；categoryId / tags（逗号分隔）/ pinned / lastVerifiedAt / sourcePath（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"title":"家庭服务器","content":"# 家庭服务器","categoryId":2,"tags":"服务器,运维"}' "https://nav.example.com/api/notes"
```
响应示例：{"id":10,"title":"家庭服务器","content":"# 家庭服务器","categoryId":2,"visibility":"private","ownerId":1}

### PATCH /api/notes/{id} — 更新条目
只传要改的字段；categoryId 传 null 移到未分类。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"content":"# 家庭服务器（已更新）","lastVerifiedAt":"2026-01-01T00:00:00.000Z"}' "https://nav.example.com/api/notes/10"
```
响应示例：{"id":10,"title":"家庭服务器","content":"# 家庭服务器（已更新）"}

### DELETE /api/notes/{id} — 删除条目
真删除，不可恢复。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/notes/10"
```
响应示例：{"ok":true}

### POST /api/notes/import — 批量导入 / 更新（推荐）
按 sourcePath 去重：不存在新建、存在更新，重复导入不重复。categoryPath 不存在的分类自动建；不传时更新保留原分类。单次最多 200 条。
参数：entries[].sourcePath（必填，去重键，≤191 字）；entries[].title / content（必填）；entries[].categoryPath（可选，如 基础设施/家庭服务器）；entries[].tags / pinned / lastVerifiedAt（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"entries":[{"sourcePath":"infra/home-server","title":"家庭服务器","content":"# 家庭服务器","categoryPath":"基础设施/家庭服务器","tags":"服务器,运维"}]}' "https://nav.example.com/api/notes/import"
```
响应示例：{"ok":true,"created":1,"updated":0,"ids":[10]}

## 书签（bookmarks）
分组 → 文件夹（多层嵌套）→ 条目。批量写入用扁平导入：group 分组名 + folderPath 文件夹路径自动建，同组同 URL 跳过。

### GET /api/groups — 全部分组（含文件夹树与条目）
返回可见分组，每组含 items 与 folders 树（文件夹含 items 与子 folders）。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/groups"
```
响应示例：{"groups":[{"id":1,"name":"收藏","visibility":"private","items":[],"folders":[{"id":5,"name":"开发","parentId":null,"items":[{"id":9,"title":"文档站","url":"https://example.com/docs"}],"folders":[]}]}]}

### GET /api/items — 搜索书签
扁平搜索可见条目，写入前先搜防重复。
参数：q（可选，标题/URL/描述关键词）
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/items?q=文档"
```
响应示例：{"items":[{"id":9,"groupId":1,"title":"文档站","url":"https://example.com/docs","visibility":"private"}]}

### GET /api/items/{id} — 书签详情
单条详情。他人的私有条目返回 404。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/items/9"
```
响应示例：{"id":9,"groupId":1,"title":"文档站","url":"https://example.com/docs","description":null,"visibility":"private"}

### POST /api/bookmarks/import — 批量导入书签（推荐）
扁平格式：group 分组名（默认「书签」）、folderPath 文件夹路径自动建（≤10 层）。去重：分组同名复用、同组同 URL 跳过、文件夹同父同名复用。全部私有，单次最多 500 条。响应 created/skipped/failed 计数（分组+条目+文件夹合计）。
参数：entries[].title / url（必填，url 须 http/https/ftp）；entries[].group / folderPath（如 开发/文档）/ description / lanUrl / iconUrl（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"entries":[{"title":"文档站","url":"https://example.com/docs","group":"收藏","folderPath":"开发/文档","description":"官方文档"}]}' "https://nav.example.com/api/bookmarks/import"
```
响应示例：{"created":3,"skipped":0,"failed":0,"errors":[]}

### POST /api/groups — 新建分组
令牌只能建私有分组。
参数：name（必填，≤128 字）；icon（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"name":"收藏"}' "https://nav.example.com/api/groups"
```
响应示例：{"id":1,"name":"收藏","visibility":"private","ownerId":1,"sort":0}

### PATCH /api/groups/{id} — 更新分组
改名/图标，只传要改的字段。公共分组令牌不能改。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"name":"我的收藏"}' "https://nav.example.com/api/groups/1"
```
响应示例：{"id":1,"name":"我的收藏","visibility":"private"}

### DELETE /api/groups/{id} — 删除分组
连同组内条目与文件夹一起删，不可恢复，删前先确认。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/groups/1"
```
响应示例：{"ok":true}

### POST /api/items — 新建书签条目
groupId 须是自己的私有分组；令牌不能往公共分组加。
参数：groupId / title / url（必填）；description / lanUrl（内网地址）/ iconUrl（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"groupId":1,"title":"文档站","url":"https://example.com/docs"}' "https://nav.example.com/api/items"
```
响应示例：{"id":9,"groupId":1,"title":"文档站","url":"https://example.com/docs","visibility":"private"}

### PATCH /api/items/{id} — 更新书签条目
只传要改的字段；groupId 可移到自己的其他私有分组。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"title":"官方文档"}' "https://nav.example.com/api/items/9"
```
响应示例：{"id":9,"groupId":1,"title":"官方文档","url":"https://example.com/docs"}

### DELETE /api/items/{id} — 删除书签条目
真删除，不可恢复。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/items/9"
```
响应示例：{"ok":true}

### POST /api/folders — 新建文件夹
parentId 不传建在分组根层，传值建子文件夹（空文件夹合法，≤10 层）。
参数：groupId / name（必填）；parentId / description / icon（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"groupId":1,"name":"开发"}' "https://nav.example.com/api/folders"
```
响应示例：{"id":5,"groupId":1,"parentId":null,"name":"开发","visibility":"private"}

### PATCH /api/folders/{id} — 更新 / 移动文件夹
name/description/icon；parentId null 移到根层、数字挂到该文件夹下（防环）。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"name":"开发工具"}' "https://nav.example.com/api/folders/5"
```
响应示例：{"id":5,"groupId":1,"parentId":null,"name":"开发工具"}

### DELETE /api/folders/{id} — 解散文件夹
只删本层：链接保留在分组里，子文件夹提升到上一层。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/folders/5"
```
响应示例：{"ok":true}

### POST /api/folders/{id}/items — 条目移入文件夹
条目与文件夹须同分组；条目在同组至多属一个文件夹，会先移出旧文件夹。
参数：itemId（必填）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"itemId":9}' "https://nav.example.com/api/folders/5/items"
```
响应示例：{"ok":true}

### DELETE /api/folders/{id}/items/{itemId} — 条目移出文件夹
条目回到分组直属区，不删条目。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/folders/5/items/9"
```
响应示例：{"ok":true}

## 提示词（prompts）
title + content，带 category 分类与 tags 标签。批量导入按 title 去重更新。

### GET /api/prompts — 搜索 / 列表提示词
q 匹配标题/正文/分类/标签。
参数：q（可选）
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/prompts?q=翻译"
```
响应示例：{"prompts":[{"id":3,"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en","visibility":"private"}]}

### GET /api/prompts/{id} — 提示词详情
单条详情。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/prompts/3"
```
响应示例：{"id":3,"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en"}

### POST /api/prompts — 新建提示词
令牌写入强制私有。
参数：title / content（必填）；category（≤64 字）/ tags（逗号分隔）（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en"}' "https://nav.example.com/api/prompts"
```
响应示例：{"id":3,"title":"翻译","content":"把下面内容译成英文…","visibility":"private"}

### PATCH /api/prompts/{id} — 更新提示词
只传要改的字段。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"content":"新版提示词…"}' "https://nav.example.com/api/prompts/3"
```
响应示例：{"id":3,"title":"翻译","content":"新版提示词…"}

### DELETE /api/prompts/{id} — 删除提示词
真删除，不可恢复。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/prompts/3"
```
响应示例：{"ok":true}

### POST /api/prompts/import — 批量导入提示词（推荐）
按 title 去重（本人私有范围内）：命中更新、未命中新建。单次最多 200 条，全部私有。
参数：entries[].title / content（必填）；entries[].category / tags（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"entries":[{"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en"}]}' "https://nav.example.com/api/prompts/import"
```
响应示例：{"ok":true,"created":1,"updated":0,"ids":[3]}

## Skill（skills）
name 标识 + title + Markdown content + files 整包源码。同步本地已装 Skill 时必须带 files 整包（SKILL.md 连同 scripts/references/assets 等全部文本文件），只传 content 源码过不来。批量导入按 name（无 name 用 title）去重更新，同名重复同步不重复创建。

### GET /api/skills — 搜索 / 列表 Skill
q 匹配标题/正文/描述/标签。
参数：q（可选）
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/skills?q=部署"
```
响应示例：{"skills":[{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤…","tags":"ops","visibility":"private"}]}

### GET /api/skills/{id} — Skill 详情
单条详情，含 Markdown 全文。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/skills/4"
```
响应示例：{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤…"}

### POST /api/skills — 新建 Skill
令牌写入强制私有。
参数：title / content（必填）；name / description / sourceUrl / version / tags（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"name":"deploy","title":"部署","content":"# 部署步骤…","tags":"ops"}' "https://nav.example.com/api/skills"
```
响应示例：{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤…","visibility":"private"}

### PATCH /api/skills/{id} — 更新 Skill
只传要改的字段。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"content":"# 部署步骤 v2…"}' "https://nav.example.com/api/skills/4"
```
响应示例：{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤 v2…"}

### DELETE /api/skills/{id} — 删除 Skill
真删除，不可恢复。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/skills/4"
```
响应示例：{"ok":true}

### POST /api/skills/import — 批量导入 Skill（推荐）
按 name（无 name 用 title）去重：命中更新、未命中新建。单次最多 200 条，全部私有。
参数：entries[].title / content（必填）；entries[].name / description / sourceUrl / version / tags（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"entries":[{"name":"deploy","title":"部署","content":"# 部署步骤…","tags":"ops"}]}' "https://nav.example.com/api/skills/import"
```
响应示例：{"ok":true,"created":1,"updated":0,"ids":[4]}

## 待办（todos）
title + description + dueAt 截止时间 + done 状态。批量导入按 title 去重更新。

### GET /api/todos — 搜索 / 列表待办
未完成在前。q 匹配标题/描述。
参数：q（可选）
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/todos?q=域名"
```
响应示例：{"todos":[{"id":6,"title":"续费域名","description":"到期前续","done":false,"dueAt":"2026-02-01T00:00:00.000Z","visibility":"private"}]}

### GET /api/todos/{id} — 待办详情
单条详情。
```bash
curl -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/todos/6"
```
响应示例：{"id":6,"title":"续费域名","description":"到期前续","done":false}

### POST /api/todos — 新建待办
令牌写入强制私有。
参数：title（必填）；description / dueAt（ISO 8601）/ done（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"title":"续费域名","description":"到期前续","dueAt":"2026-02-01T00:00:00.000Z"}' "https://nav.example.com/api/todos"
```
响应示例：{"id":6,"title":"续费域名","done":false,"visibility":"private"}

### PATCH /api/todos/{id} — 更新待办
只传要改的字段；done=true 标记完成。
```bash
curl -X PATCH -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"done":true}' "https://nav.example.com/api/todos/6"
```
响应示例：{"id":6,"title":"续费域名","done":true}

### DELETE /api/todos/{id} — 删除待办
真删除，不可恢复。
```bash
curl -X DELETE -H "Authorization: Bearer gk_你的令牌" "https://nav.example.com/api/todos/6"
```
响应示例：{"ok":true}

### POST /api/todos/import — 批量导入待办（推荐）
按 title 去重：命中更新、未命中新建。单次最多 200 条，全部私有。
参数：entries[].title（必填）；entries[].description / dueAt / done（可选）
```bash
curl -X POST -H "Authorization: Bearer gk_你的令牌" -H "Content-Type: application/json" -d '{"entries":[{"title":"续费域名","description":"到期前续","dueAt":"2026-02-01T00:00:00.000Z"}]}' "https://nav.example.com/api/todos/import"
```
响应示例：{"ok":true,"created":1,"updated":0,"ids":[6]}
