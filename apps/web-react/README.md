# @geeknav/web

GeekNav 前端：React 19 + TypeScript + Vite + Tailwind CSS 4。

三层 UI 分工：

1. **shadcn/ui**（`src/components/ui/`）— 基础组件与全局 token（`src/index.css`），深/浅色双模式。
2. **Animate UI** — 只给基础组件加动效，不改布局/颜色/尺寸，保留 props/aria/disabled。
3. **Cult UI**（`src/components/feature/`）— 特色组件，自带 motion，不叠 Animate UI。

第三方组件在文件头标注来源；Animate UI 为 MIT + Commons Clause（不可打包售卖分发），Cult UI/shadcn 按其各自许可使用。

```bash
npm ci
npm run dev        # Vite 开发服务器
npm run build      # tsc 检查 + 生产构建到 dist/
npm run typecheck
npm run mock-api   # 无后端时用假 API 联调 UI
```

页面在 `src/pages/`，业务组件在 `src/components/{nav,ops,profile,content,layout,auth,common}/`，
API client 在 `src/api/`，状态在 `src/stores/`（zustand），9 语言文案在 `src/lib/i18n-dict.json`。
新增文案必须同步全部语言（无繁体中文）。验证脚本见 `scripts/verify-*.mjs`。
