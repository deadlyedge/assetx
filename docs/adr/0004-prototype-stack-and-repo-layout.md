# 原型的技术栈与仓库布局

Cargo workspace:核心是独立 crate `crates/assetx-core`(不依赖 Tauri),Tauri 壳在 `apps/desktop/src-tauri`,前端在 `apps/desktop/src`(Tauri 2 + React + TypeScript,包管理与脚本用 bun)。SQLite 用 `rusqlite`(bundled,含 FTS5)而不是 `sqlx`:核心跑在后台任务线程上,扫描与哈希是 CPU/IO 密集而非高并发 IO,同步 API 更简单,SQLite 特性(WAL、FTS5、自定义函数)也更好控制。

## Considered Options

- 平坦布局(根 `src/` + `src-tauri/`,core 作为 `src-tauri` 的依赖):更贴 Tauri 默认模板,但核心一旦要单独测试或被插件/CLI 复用就得重整。
- `sqlx`:编译期检查 SQL、async;代价是引入 async 运行时与更重的依赖,而当前没有需要它的并发模型。

## Consequences

- `crates/assetx-core` 可独立 `cargo test`,P1 的验收不依赖 UI。
- 前端脚手架用 `bunx create-tauri-app`,Tauri identifier 取 `com.deadlyedge.assetx`,产品名 `assetX`。
