# 复盘：桌面壳对齐原型、App.tsx 拆分、图标与日志落盘（2027-01-02）

范围：`d7c575f..62523ea`（共 16 个提交）。这一轮不改数据模型（除新增 `paths` / `logs` 两个模块与 ADR 0006），主要把桌面壳拉回布局原型与白皮书第 10 节，并把前端从一个文件拆成按职责分层的模块。

## 交付

**UI 对齐原型 / 白皮书 10 节**
- 子窗口圆角、去掉标题栏底色与下边线、六 px 间隙；图标全套换成原型路径（`lib/icons.tsx`）。
- 程序图标接入 `design/logo-ax.png`：`gen_icon` 生成 PNG/ICO/ICNS 到 `src-tauri/icons`，顶栏 `AppLogo` 用同一张。
- 顶栏（白皮书 10.1）：菜单按钮下拉（Library / Workspace）、应用图标、后退/前进（禁用）、刷新索引、预设、全局搜索、任务与历史、最小化/最大化/关闭；空白处 `startDragging()` 拖窗口。
- 子窗口壳 `PaneShell`：Blender 风格插件下拉（不再写窗口名）、分割/最大化/关闭、三个角点；拖标题栏停靠/交换、拖角点分割/合并、拖边界改尺寸全部对照原型重写。
- 资产集子窗口：底部 “+” 横条弹窗添加文件夹；每行数量前 hover 铅笔开弹窗改名（改磁盘目录名）/两步删除（移出库，`remove_set`）；列表左对齐。
- 资产集多选：Ctrl+点击自动拆分网格并排对比，再次 Ctrl+点击折叠；单选关闭自动拆分出来的窗口（`state.auto`）。
- 取消 Export 按钮，改成变更后自动重扫并重写 `.assetx.jsonl`（临时同步，等 watcher）。
- 任务与历史：纯日志列表弹窗（`ActivityLog`）；日志按天写 `%APPDATA%\assetX\logs\YYYY-MM-DD.log`，与 `jobs` 表分开（ADR 0006）。

**结构**
- `App.tsx` 1596 → 约 430 行；新增 `hooks/`（`useWorkspace` / `useLibrary` / `useGestures` / `useLogs`）、`lib/`（`api` / `types` / `views` / `paths` / `geometry` / `workspace-ops` / `icons`）、`components/`（`Titlebar` / `GridArea` / `panes` / `SetsPane` / `ActivityLog`）。约定写进 `AGENTS.md`「前端结构」。
- core：`paths`（`%APPDATA%\assetX`，`migrate_legacy` 从旧目录拷一次）、`logs`（按天文本日志）、`folders::remove_set`、扫描只在被扫 root 之下判定缺失。测试 24 → 27（p3 +1，新 p7）。

## 坑与根因

| 现象 | 根因 | 教训 |
| --- | --- | --- |
| 资产集里冒出评分卡 / Tag 过滤 / 假终端光标，被反复打回 | 加了原型里不存在的东西 | **原型优先**：布局原型与白皮书第 10 节是 UI 的唯一事实来源，原型没有的控件不做 |
| 子窗口 `padding: 4px` 却毫无间隙 | `.area` 是 `position:absolute; inset:0`，绝对定位参照 padding box | 布局看**计算样式/盒模型**，有浏览器就量一遍 |
| 拖边界时尺寸被「吸附」到边界 | 每帧把累计位移加到**当前**宽度上，叠加漂移 | 拖拽一律用**指针绝对位置**算目标值，边界按下时算一次 |
| 「添加文件夹」后整库资产变空 | `scan_root_in` Pass B 用全库快照判定缺失 | 扫描只对自己 root 之下负责；索引写入要有反向测试 |
| 窗口按钮/拖窗口无反应 | Tauri 2 `decorations:false` 需显式 `core:window:allow-*`；`data-tauri-drag-region` 只对自身生效 | 权限写进 `capabilities/default.json`；拖动用 `onPointerDown` → `startDragging()` 并排除交互元素 |
| 本机 `tauri dev` 偶发不感知改动 | 长跑 dev server 监听漏事件 | 先 `Invoke-WebRequest http://localhost:1420/src/...` 看服务端模块；不行就 touch 或重启 dev |
| 说「已提交」但改动没进 git | 提交前没复核 | 自称完成前必须复核 `git status` / `git log -1` |

## 验证技巧（可复用）

- **浏览器 + stub IPC 验证 UI**：`chrome-devtools` 打开 `http://localhost:1420`，注入
  `window.__TAURI_INTERNALS__ = { invoke: (cmd) => Promise.resolve(fake(cmd)), transformCallback: (cb) => cb }`
  即可脱离 Tauri 窗口渲染真实组件，再用 `evaluate_script` 读计算样式、断言 DOM。
- core 新行为先写红测：`p3_sets` 的 `remove_set` / `scanning_one_folder_keeps_other_folders_present`，`p7_logs` 的按天文件读写。

## 环境改进候选（按严重度）

1. **无自动化守卫**：没有 CI / pre-commit 跑 `cargo test -p assetx-core`、`bunx tsc --noEmit`、`biome check`、`bun run build`；`biome check` 现有 2 个 error 级诊断没人拦。建议加 `apps/desktop` 的 `check` 脚本 + 一个 GitHub Actions job。
2. **常驻指针「原型优先」**：本轮最大的返工来源是发明原型没有的 UI。建议写进 `AGENTS.md`（见下条）。
3. **浏览器验证方法未成文**：上面的 stub IPC 技巧应写进 `docs/agents/`，由 `AGENTS.md` 一行指向。
4. **UI 无单测**：`lib/geometry`、`lib/workspace-ops` 是纯函数，适合上 vitest。
5. **双 README 易漏**：曾把中文改动打到 `README.md`（编辑失败被拦），两份要成对改。

## 尚未完成 / 下一步

见 `docs/plan/2027-01-02-m1-closeout-and-m2-start.md`。
