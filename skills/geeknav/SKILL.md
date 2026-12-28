---
name: geeknav
description: 把用户丢过来的链接书签、待办、文档、提示词、Skill 整理写入 GeekNav，或从 GeekNav 查询这些个人内容时使用。覆盖知识库、书签（分组/文件夹）、提示词、Skill、待办五类，批量导入自动去重。用户说「整理放进 nav」「存到 GeekNav」「帮我收藏这些链接」「把这段记录里的待办记下来」时触发。
---

# GeekNav 个人内容整理

通过 `scripts/geeknav.py` 调用 GeekNav API，把杂乱内容分类归位到五类：知识库（notes）、书签（bookmarks）、提示词（prompts）、Skill（skills）、待办（todos）。

## 配置

令牌只走环境变量，绝不写进文件、日志或回复：

```bash
export GEEKNAV_BASE_URL="https://nav.example.com"   # 用户的 GeekNav 站点地址
export GEEKNAV_TOKEN="gk_你的令牌"                   # 个人中心 -> API 令牌创建
```

没配好时先向用户要站点地址，并提示他到个人中心创建令牌（勾选需要的范围，默认五类全开）。不要让用户把令牌贴进聊天以外的公开渠道；拿到后只放环境变量。

## 脚本命令

```bash
python3 scripts/geeknav.py search <notes|bookmarks|prompts|skills|todos> [关键词]
python3 scripts/geeknav.py list   <资源>
python3 scripts/geeknav.py add    <资源> --json '{"title":"..."}'
python3 scripts/geeknav.py import <资源> --file entries.json   # 批量，数组或 {"entries":[...]}
python3 scripts/geeknav.py update <资源> <id> --json '{"title":"..."}'
python3 scripts/geeknav.py delete <资源> <id>
python3 scripts/geeknav.py sync-skills [目录...]  # 本地已装 Skill 整包同步（默认扫 ~/.trae/skills、~/.muse/skills 等）
```

输出都是 JSON。401=令牌问题，403=范围没勾选（服务器相关永远无权限，不要尝试），404=不存在或不属于用户。

## 工作流

用户把杂乱内容丢过来时，主动按五类归位，一份材料可拆到多类：

1. **一堆链接/书签** → 先 `search bookmarks <关键词>` 去重，再按主题归类，写 entries.json 后 `import bookmarks`：
   每条 `{"title":"站点名","url":"https://...","group":"第一层大分类分组名（如 游戏）","folderPath":"分组内文件夹路径（如 开放世界）","description":"一句用途"}`。第一层分类放 group，不要塞进 folderPath。
   folderPath 自动建文件夹；同组同 URL 服务端自动跳过。
2. **一段文字/会议记录/聊天记录** → 提取待办（做什么、截止时间），`import todos`：
   每条 `{"title":"...","description":"...","dueAt":"2026-02-01T00:00:00.000Z"}`。没有明确待办不要硬凑。
3. **文档/笔记/资料** → 整理成 Markdown 知识库条目，`import notes`：
   每条 `{"sourcePath":"infra/home-server","title":"...","content":"# Markdown 正文","categoryPath":"基础设施/家庭服务器","tags":"关键词1,关键词2"}`。
   sourcePath 用稳定英文路径，是去重键：更新同一条用同一个 sourcePath。
4. **好用的提示词** → `import prompts`：`{"title":"...","content":"...","category":"分类","tags":"标签"}`，按 title 去重。
5. **Skill/工作流/操作手册** → `import skills`：`{"name":"english-id","title":"...","content":"# Markdown 步骤","tags":"标签"}`，按 name 去重。
6. **同步本地已装 Skill**（用户说「把我已装的 Skill 同步到 GeekNav」）→ 直接跑 `sync-skills [目录]`：
   脚本扫描 Skill 目录（默认 ~/.trae/skills、~/.muse/skills、~/.codex/skills、项目 .trae/skills 等，
   扫不到提示用户手动指定），逐个读 SKILL.md + 全部文本文件整包同步，输出每个 Skill 文件数/跳过项。
   手工调 API 时同理：import skills 必须带 `files:[{"path":"scripts/run.py","content":"..."}]` 整包，
   只传 content 源码过不来。限制单文件 ≤512KB、整包 ≤5MB、≤200 文件，超限跳过并汇报；
   二进制只记录路径/大小/哈希。重复同步同名更新不重复创建。

写入前先搜索避免重复；分类、文件夹、标签命名保持稳定，不要每次换一套。完成后简要汇报：每类写了几条、放在哪个分类/文件夹、跳过多少重复。

## 安全规则

- 令牌只从环境变量读，不写进任何文件、条目内容、日志或对外输出。
- 写入内容一律私有（服务端强制）；不要尝试设为公共，公共内容也改删不了。
- 服务器、监控、告警、终端、Docker、管理员、站点设置、备份、用户管理接口令牌永远无权限，不要尝试。
- 删除任何内容前先向用户确认；整理类大改动（批量移动/重命名/删除/重新归类）先列计划给用户看，确认后再执行。
- 安全兜底（五类都有）：批量导入/排序/删除前服务端自动保存写前快照（最近 20 份）。
  整理结果不对，提醒用户去 GeekNav 界面「AI 接入 → 快照与恢复」一键恢复；
  快照恢复只有用户登录界面能做，令牌无权，不要尝试。
- 网络中断直接重试：脚本 import 自动生成幂等键并在断网/5xx 时用同一键重试，
  服务端返回第一次结果、不会重复创建；批量导入事务化，要么全成要么全回滚。
- 知识库内容核实/更新后带上 `lastVerifiedAt`（当前时间 ISO 8601）。
