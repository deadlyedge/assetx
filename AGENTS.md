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

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `deadlyedge/assetx`, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
