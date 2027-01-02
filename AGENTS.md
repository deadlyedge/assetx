# assetX

本地优先的设计师资产整理与查看系统。设计文档在 `docs/whitepaper/`（当前版本 `AssetX 设计师资产管理应用白皮书 v0.6.md`），可交互布局原型在 `docs/whitepaper/AssetX 布局原型 .patch1.html`，历史版本与配套 Schema 在 `docs/references/`。

## 开发

- 核心：`crates/assetx-core`（独立 crate，不依赖 Tauri）；`cargo test -p assetx-core` 跑 P1 验收。
- 手测：`cargo run -p assetx-core -- --db <db 路径> scan <目录>`，`ls` 列出位置。
- 壳：`apps/desktop`（Tauri 2 + React + TS，bun）；`cd apps/desktop && bun run tauri dev`。
- 图标：`design/logo-ax.png` 是源图。改图标后跑 `cargo run -p assetx-core --example gen_icon -- apps/desktop/src-tauri/icons --source design/logo-ax.png` 重生 `src-tauri/icons` 全套（PNG/ICO/ICNS），顶栏用 `src/assets/logo-ax.png`。
- 应用目录：`%APPDATA%\assetX`（`core.db`、`thumbs/`、`workspace.json`、`logs/` 平级）。旧路径 `%APPDATA%\deadlyedge\assetX\data` 由 `paths::migrate_legacy` 在启动时拷过去（只拷不删）。
- 日志：`logs/YYYY-MM-DD.log`，按天一个文件、一行 `HH:MM:SS<TAB>内容`；与 `jobs` 表（后台任务）分开，见 `docs/adr/0006-logs-are-daily-files-beside-jobs.md`。
- 术语见 `GLOSSARY.md`，已定决策见 `docs/adr/`。
- 开发计划：进行中的计划在 `docs/plan/`（写法与归档规则见 `docs/plan/README.md`），当前计划 `docs/plan/2027-01-02-m1-closeout-and-m2-start.md`。
- **阶段计划完成后（必做）**：先把该计划文档顶部状态改为「已完成（YYYY-MM-DD）」并补结果摘要，再用 `git mv` 移入 `docs/references/历史开发计划/`，然后在 `docs/plan/` 写下一阶段计划。
- 复盘见 `docs/retro/`（只读参考，不回写）。

## 约定

- **英文**用于：界面文案、代码（标识符、注释、日志、测试名、提交信息）、`README.md`。
- `README.md` 为英文；改 `README.md` 时同步改 `README.zh-CN.md`，两份内容保持一致。
- **中文**用于：设计文档（`docs/whitepaper/`、`docs/references/`）、`GLOSSARY.md`、`docs/adr/`、本文件。
- 测试数据里的中文（如文件名、标签）不算违反：中文路径与分词需要被测试。

## 前端结构（apps/desktop/src）

界面代码按职责分模块，不要堆回单个 `App.tsx`：

- `App.tsx`：组合根。只放子窗口摆放、对话框与提示；不写纯算法、不放图标路径。
- **原型优先**：改界面先读布局原型 `docs/whitepaper/AssetX 布局原型 .patch1.html` 与白皮书第 10 节；原型没有的控件不做。
- `hooks/`：状态与动作。`useWorkspace.ts` 持有布局文档、持久化与结构变换（分割/关闭/合并/停靠/预设）；`useLibrary.ts` 持有资产集、当前选中项与评分/旗标/重命名/摘要/删除动作；`useGestures.ts` 把指针位置换成工作区变换（拖边界改大小、拖标题栏停靠/交换、拖角点分割/合并）；`useLogs.ts` 经 `append_log`/`read_logs` 读写 `%APPDATA%\assetX\logs`（顶栏任务与历史弹窗读它）。
- `lib/`：不依赖 React（`.tsx` 图标例外），可单测。
  - `api.ts` 所有 IPC 命令的带类型门面（命令名只在这里出现）；`types.ts` 与 Rust DTO 对齐的模型类型；`views.ts` 子窗口插件 id 与下拉标签；`paths.ts` 路径工具。
  - `geometry.ts` 纯几何：瀑布流排布、虚拟滚动查找、分割线、`MIN` 等常量。
  - `workspace-ops.ts` 纯工作区变换（关闭/分割/合并/可合并判断），只接受 draft。
  - `icons.tsx` 原型那套 16px 描边图标。
- `components/`：宽入深出的 React 组件（props 进、事件出），不直接 `invoke`（一律走 `lib/api.ts`）。
  - `Titlebar.tsx` 自绘顶栏/标题栏（白皮书 10.1：图标、后退/前进/刷新、预设、全局搜索、任务与历史、窗口按钮；空白处调 `startDragging` 拖窗口）；`panes.tsx` 子窗口壳（Blender 风格插件下拉 + 角点/分割由外层负责）与 filter/preview/meta 面板；`GridArea.tsx` 网格子窗口；`SetsPane.tsx` 资产集子窗口（列表 + 数量前的 hover 铅笔弹窗改名/移出库 + 底部“+”横条添加文件夹）；`ActivityLog.tsx` 任务与历史终端弹窗。
- 新增子窗口插件 = 在 `lib/views.ts` 加 id 与标签，在 `components/` 加一个 pane，再在 `App.tsx` 渲染分支挂上；不要复制头部/角点/分割代码。
- 样式集中在 `App.css`，类名沿用布局原型（`.area/.in/.hd/.bd/.set/.chip/.sum` 等）。
- 改完跑：`cd apps/desktop && bunx tsc --noEmit && bun run build`。

## Agent skills

工艺 skills 包： Matt Pocock 的工程 skills（装在 `~/.agents/skills/`，不在本仓库内），入口是 `ask-matt`（不知道用哪个流程时先问它）。常用流程：`grill-with-docs` 把想法拷问到能落纸（产物进 `GLOSSARY.md` / `docs/adr/`）、`to-spec` → `to-tickets` → `implement` → `tdd` → `code-review` 跑多会话开发、`improve-codebase-architecture` 与 `codebase-design` 整理架构（本仓库前端模块拆分即按这套词汇）、`research` / `handoff` / `retro` 做调研与交接。

下面三项是该 skills 包在本仓库的配置（具体见 `docs/agents/`）：

### Issue tracker

Issues and specs live as GitHub issues in `deadlyedge/assetx`, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
