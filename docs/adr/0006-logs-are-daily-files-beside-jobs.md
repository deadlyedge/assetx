# 日志按天落盘，与任务分开

“任务与历史”把两件读者不同的事放在了一起：**日志（log）** 是给人看的操作历史（扫了什么、改了什么、同步写了什么），**任务（job）** 是后台作业（扫描、缩略图、pHash），有状态、有进度、有失败。把日志写进 `jobs` 表会互相污染：日志条数多、无生命周期；任务条数少、需要状态机。

## 决定

- 日志是纯文本，写在应用目录的 `logs/` 下，**每天一个新文件**：`YYYY-MM-DD.log`，一行一条 `HH:MM:SS<TAB>内容`，只追加。读写实现在 `assetx-core::logs`（`append_in` / `read_recent_in`），壳通过 IPC `append_log` / `read_logs` 使用。
- `core.db` 里的 `jobs` 表保留给真正的后台任务（本阶段尚未接入）。日志不写进主库。
- 应用目录不再使用 `directories::ProjectDirs`（`%APPDATA%\deadlyedge\assetX\data`），改为 `%APPDATA%\assetX`：`core.db`、`thumbs/`、`workspace.json`、`logs/` 平级。启动时 `paths::migrate_legacy` 把旧目录文件拷到新目录（只拷不删）。

## Considered Options

- **日志进 SQLite（`jobs` 或新表）**：要加 schema、清理策略与查询；而日志是可丢弃的运行记录，不是主控数据。不采用。
- **单个日志文件**：会无限增长、不便按天查看和清理；改为按天分文件。不采用。
- **继续用 `%APPDATA%\deadlyedge\assetX\data`**：多两层嵌套、路径里带组织名对本地优先应用没有意义。改为 `%APPDATA%\assetX`。

## Consequences

- `useLogs` 启动时 `read_logs(500)` 读回最近记录，之后每条操作本地追加一行并 `append_log` 写盘；重启后历史仍在。
- 旧目录保留不删；用户想清理可自行删除 `%APPDATA%\deadlyedge`。
- 导入外部改动的能力（便携层回流）仍属后续里程碑，不在本 ADR 范围。
