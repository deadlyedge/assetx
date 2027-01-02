# assetX

本地优先的个人设计师资产整理与查看系统。

[English](README.md)

设计文档在 [`docs/whitepaper/`](docs/whitepaper/)（当前 v0.6）；术语在 [`GLOSSARY.md`](GLOSSARY.md)，已定决策在 [`docs/adr/`](docs/adr/)。

## 状态

- **P1 完成**：核心数据库、目录扫描、身份规则（移动、改名、原地修改后评分不丢）。
- **P2 完成**：WebP 缩略图并行生成、宽高入索引、瀑布流虚拟滚动。
- **P3 完成**：资产集即文件夹——登记、简介、重命名（即重命名目录）、双资产集对比。
- **P4 完成**：查询 AST 过滤、全文搜索（trigram FTS5，不足三字回退 LIKE）、评分、旗标、标签、分面计数。
- **P5 完成**：工作区布局——千分比矩形区域、拖边界调尺寸、拖角点向内分割或拖到相邻区合并、拖标题栏到边缘停靠或到中央交换、最大化（Ctrl+Space）、关闭、Browse/Cull 预设、重启恢复布局与所选资产集。
- **P6 完成**：`.assetx.jsonl` 单向导出——每个资产集一份压缩快照（`folder` 记录在前，后接 `asset` 记录），资产带 `rev`，原子写入；CLI `export` 与界面上的 Export 按钮。
- **下一步**：按布局原型统一打磨视觉与 P5 交互细节。

## 设计理念

白皮书的核心主张，术语见 [`GLOSSARY.md`](GLOSSARY.md)：

- **文件优先。** 默认不修改原文件：不写 XMP、不生成 sidecar。assetX 派生的一切（缩略图、向量、路径词）都可丢弃、可重建；写入文件是按格式、按用户授权的可选项。
- **身份由内容决定，位置只是属性。** 一个资产就是 `blake3:<64 hex>`；移动、改名、复制都不会丢评分、标签和说明。身份规则只有五条，全部有测试覆盖。
- **资产集就是文件夹。** 一个概念、一处承载名称、一个文件系统落脚点——不设收藏集或虚拟文件夹。名称就是目录名，重命名资产集就是重命名目录；跨目录的归类交给标签。
- **名字就是可检索的词汇。** 目录名与文件名变成路径词：派生、入索引、可像标签一样过滤，但不混进用户标签。起好名字就有回报，不打标签也能搜到。
- **两层存储。** `core.db`（SQLite，WAL）是运行期唯一主控；目录内的 `.assetx.jsonl` 是便携层，用追加 + 墓碑 + 压缩写成，用于双向核对、迁移和 Agent 读取，以后可以反向导入。
- **所有入口共用一套查询 AST。** 界面过滤、本机保存的查询、MCP、插件说的是同一棵 JSON 查询树，由核心编译成 SQL。
- **只建议，不静默修改。** 检出的版本关系与重复以建议呈现，由人确认后生效。
- **插件是进程。** JSON-RPC over stdio，每插件一个子进程，崩溃隔离，能力与命名空间在 manifest 中声明。核心不含领域逻辑；RAW、PSD、3D、字体、ML 都由插件接入。
- **为单个设计师做的工具，不是 DAM。** 协作、审批、分发不在范围内，白皮书 1.5 节划定了这条边界。

路线图一行：**P1** 索引与身份规则 → **P2** 缩略图与瀑布流 → **P3** 资产集与简介 → **P4** 评分标签与搜索 → **P5** 工作区布局 → **P6** `.assetx.jsonl` 导出；之后是插件、MCP、相似度、版本堆叠（白皮书 M2–M5）。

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

- `core.db`、缩略图（`thumbs/<前缀>/<hash>_400.webp`）、`workspace.json`（布局）与 `logs/YYYY-MM-DD.log`（操作日志，按天一个文件）都在应用目录 `%APPDATA%\assetX` 下；`--db` / `--data` 可覆盖数据库 / 缩略图目录。
- `.assetx.jsonl`（便携层）已自动写出：每次库变更后重扫目录并重写 `.assetx.jsonl`。
- **日志**是磁盘上的纯文本；后台**任务**是另一回事（`core.db` 的 `jobs` 表，尚未接入）。

## 约定

界面文案、代码与 README 用英文；设计文档（白皮书、参考资料、词汇表、ADR）保持中文。改 `README.md` 时同步改 `README.zh-CN.md`。
