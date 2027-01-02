# assetX

本地优先的设计师资产整理与查看系统。设计文档在 `docs/whitepaper/`（当前版本 `AssetX 设计师资产管理应用白皮书 v0.6.md`），可交互布局原型在 `docs/whitepaper/AssetX 布局原型 .patch1.html`，历史版本与配套 Schema 在 `docs/references/`。

## 开发

- 核心：`crates/assetx-core`（独立 crate，不依赖 Tauri）；`cargo test -p assetx-core` 跑 P1 验收。
- 手测：`cargo run -p assetx-core -- --db <db 路径> scan <目录>`，`ls` 列出位置。
- 壳：`apps/desktop`（Tauri 2 + React + TS，bun）；`cd apps/desktop && bun run tauri dev`。
- 术语见 `GLOSSARY.md`，已定决策见 `docs/adr/`。

## 约定

- **英文**用于：界面文案、代码（标识符、注释、日志、测试名、提交信息）、`README.md`。
- `README.md` 为英文；改 `README.md` 时同步改 `README.zh-CN.md`，两份内容保持一致。
- **中文**用于：设计文档（`docs/whitepaper/`、`docs/references/`）、`GLOSSARY.md`、`docs/adr/`、本文件。
- 测试数据里的中文（如文件名、标签）不算违反：中文路径与分词需要被测试。

## 前端结构（apps/desktop/src）

界面代码按职责分模块，不要堆回单个 `App.tsx`：

- `App.tsx`：组合根。只放工作区/库状态、IPC 动作、子窗口摆放、对话框与提示；不写纯算法，不放图标路径。
- `lib/`：不依赖 React（`.tsx` 图标例外），可单测。
  - `types.ts` 与 Rust DTO 对齐的模型类型；`views.ts` 子窗口插件 id 与下拉标签；`paths.ts` 路径工具。
  - `geometry.ts` 纯几何：瀑布流排布、虚拟滚动查找、分割线、`MIN` 等常量。
  - `workspace-ops.ts` 纯工作区变换（关闭/分割/合并/可合并判断），只接受 draft。
  - `icons.tsx` 原型那套 16px 描边图标。
- `components/`：宽入深出的 React 组件（props 进、事件出）。
  - `Titlebar.tsx` 自绘标题栏与窗口按钮；`panes.tsx` 子窗口壳（Blender 风格插件下拉 + 角点/分割由外层负责）与 filter/preview/meta 面板；`GridArea.tsx` 网格子窗口（唯一自己 `invoke` 的组件）。
- 新增子窗口插件 = 在 `lib/views.ts` 加 id 与标签，在 `components/` 加一个 pane，再在 `App.tsx` 的渲染分支挂上；不要复制头部/角点/分割代码。
- 手势（拖标题栏停靠/交换、拖角点向内分割或合并、拖边界调整大小）只在 `App.tsx` 一处实现，行为对布局原型负责。
- 样式集中在 `App.css`，类名沿用布局原型（`.area/.in/.hd/.bd/.set/.chip/.sum` 等）。
- 改完跑：`cd apps/desktop && bunx tsc --noEmit && bun run build`。

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `deadlyedge/assetx`, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
