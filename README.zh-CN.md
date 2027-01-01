# assetX

本地优先的个人设计师资产整理与查看系统。

[English](README.md)

设计文档在 [`docs/whitepaper/`](docs/whitepaper/)（当前 v0.6）；术语在 [`GLOSSARY.md`](GLOSSARY.md)，已定决策在 [`docs/adr/`](docs/adr/)。

## 状态

- **P1 完成**：核心数据库、目录扫描、身份规则（移动、改名、原地修改后评分不丢）。
- **P2 完成**：WebP 缩略图并行生成、宽高入索引、瀑布流虚拟滚动。
- **下一步**：P3 资产集与简介、双资产集对比。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `crates/assetx-core` | 核心库：SQLite 数据模型、扫描器、身份规则、缩略图；不依赖 Tauri。 |
| `apps/desktop` | Tauri 2 + React + TypeScript 壳；bun 管理依赖，biome 负责 lint/format。 |
| `docs/` | 白皮书、参考资料、ADR、agent 文档。 |

## 环境要求

Rust 1.100+、bun 1.4+、Node 26+（仅工具链）。Windows 11 自带 WebView2 运行时。

## 常用命令

```sh
# 核心验收测试（P1 + P2）
cargo test -p assetx-core

# 用 CLI 手动扫描（必须 --release：image 与 libwebp 在 debug 下慢约 200 倍）
cargo run --release -p assetx-core -- --db <db 路径> --data <数据目录> scan <目录>
cargo run --release -p assetx-core -- --db <db 路径> ls

# 生成基准测试用图片
cargo run --release -p assetx-core --example gen_images -- <目录> <数量>

# 桌面应用
cd apps/desktop && bun install && bun run tauri dev

# 检查并格式化 TypeScript（配置在 apps/desktop/biome.json）
cd apps/desktop && bunx biome check --write src

# 前端生产构建
cd apps/desktop && bun run build
```

## 数据位置

- `core.db` 与缩略图（`thumbs/<前缀>/<hash>_400.webp`）在应用数据目录（Windows 下 `%APPDATA%\deadlyedge\assetX`），可用 `--db` / `--data` 覆盖。
- `.assetx.jsonl`（便携层）尚未写出，导出排在 P6。

## 约定

界面文案、代码与 README 用英文；设计文档（白皮书、参考资料、词汇表、ADR）保持中文。改 `README.md` 时同步改 `README.zh-CN.md`。
