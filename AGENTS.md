# assetX

本地优先的设计师资产整理与查看系统。设计文档在 `docs/whitepaper/`（当前版本 `AssetX 设计师资产管理应用白皮书 v0.6.md`），可交互布局原型在 `docs/whitepaper/AssetX 布局原型 .patch1.html`，历史版本与配套 Schema 在 `docs/references/`。

## 开发

- 核心：`crates/assetx-core`（独立 crate，不依赖 Tauri）；`cargo test -p assetx-core` 跑 P1 验收。
- 手测：`cargo run -p assetx-core -- --db <db 路径> scan <目录>`，`ls` 列出位置。
- 壳：`apps/desktop`（Tauri 2 + React + TS，bun）；`cd apps/desktop && bun run tauri dev`。
- 术语见 `GLOSSARY.md`，已定决策见 `docs/adr/`。

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `deadlyedge/assetx`, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
