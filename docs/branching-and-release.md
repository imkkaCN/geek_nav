# 分支与发布规范

## 分支规划

| 分支 | 用途 | 来源 | 合并去向 |
| --- | --- | --- | --- |
| `main` | 稳定版，随时可部署；只接受已验证合并 | — | 打版本标签发布 |
| `develop` | 日常集成，下一版功能先汇到这里 | `main` | 验证后合并到 `main` |
| `feature/<名称>` | 新功能 | `develop` | `develop` |
| `fix/<名称>` | 普通缺陷修复 | `develop` | `develop` |
| `release/<版本>` | 发版冻结，只修发版问题、改版本号与更新日志 | `develop` | `main`，再回合并 `develop` |
| `hotfix/<名称>` | 线上紧急修复 | `main` | `main`，再回合并 `develop` |

约定：

- 不直接向 `main` 提交功能代码；紧急 hotfix 除外，事后必须回合并 `develop`。
- 分支名小写英文加连字符，如 `feature/bookmark-import`、`fix/folder-title-size`。
- 合并前 CI 全绿（类型检查、后端测试、前后端构建）；UI 改动另做桌面/移动、深/浅色检查。
- 长期只保留 `main` 与 `develop`；功能/修复分支合并后删除。

## 版本与发布

- 版本号用语义化版本 `vMAJOR.MINOR.PATCH`：不兼容改动升 MAJOR，新功能升 MINOR，修复升 PATCH；首版为 `v0.1.0`。
- `package.json` 版本、`CHANGELOG.md` 与 Git 标签三者保持一致。
- 发布步骤：`develop` 验证通过 → 合并 `main` → 在 `main` 打标签 `vX.Y.Z` 并推送 → GitHub Actions 自动构建并推送 GHCR 镜像 `ghcr.io/imkkacn/geek_nav:vX.Y.Z` 与 `latest`，同时创建 GitHub Release。
- 服务器自动更新部署：部署机只拉已发布镜像标签，不在服务器上拉源码构建；可用 Watchtower 定时检查新镜像，或由发布流程 Webhook 触发部署机执行 `docker compose pull && docker compose up -d`。生产建议固定版本标签，确认后再升级，避免 `latest` 未验证自动上线。
- 回滚：把 compose 镜像标签改回上一版本并重新 `up -d`；数据库 migration 须向后兼容，破坏性改表单独在更新日志标注。
