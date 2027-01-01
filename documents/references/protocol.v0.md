下面是 v0 草案。它只覆盖图片阶段需要的部分，所有名称都可以改。

## 1. 数据模型与命名空间

**核心原则：**
- 原文件永不被修改。
- 派生数据都可以重建。
- 资产身份由内容决定，位置只是属性。

```sql
-- core.db
assets(
  id TEXT PRIMARY KEY,          -- ULID，catalog 内稳定
  content_hash TEXT NOT NULL,   -- blake3，全文件哈希
  size INTEGER, mime TEXT, kind TEXT,  -- kind: image|model3d|font|video|audio|doc|other
  created_at, updated_at
);
locations(                      -- 同一资产可有多个位置（副本）
  asset_id, path TEXT UNIQUE, mtime_ns INTEGER, size INTEGER,
  status TEXT                   -- present|missing
);
metadata(                       -- 键值，命名空间化
  asset_id, ns TEXT, key TEXT, value JSON, source TEXT,  -- source: 插件名或 user
  PRIMARY KEY(asset_id, ns, key)
);
tags(id, name, color, parent_id);
asset_tags(asset_id, tag_id);
collections(id, name, kind);    -- kind: manual|smart（smart 保存查询）
collection_items(collection_id, asset_id, position);
jobs(id, plugin, method, asset_id, state, progress, error, created_at);
```

```
-- 派生数据（可删除重建，放独立文件）
thumbs/<hash[0:2]>/<content_hash>_<size>.webp
vectors.db   -- 嵌入和感知哈希，键为 content_hash + 模型名
```

**识别规则：**
1. 先比较 `size + mtime_ns`，未变化则跳过。
2. 变化后才计算 `content_hash`。
3. 同哈希出现在新路径、旧路径消失，视为移动，只更新 `locations`。
4. 同哈希出现在新路径、旧路径仍在，视为副本，新增一条 `location`。

**元数据命名空间：**

| ns | 含义 | 写入方 |
|---|---|---|
| `core.*` | 尺寸、哈希、时间等 | 核心 |
| `exif.*`、`iptc.*`、`xmp.*` | 标准元数据，键沿用 exiftool 的标签名 | provider |
| `user.*` | 评分、标记、备注 | 用户 |
| `x.<plugin>.*` | 插件私有数据 | 对应插件 |

插件只能写自己的 `x.<plugin>.*`；其他命名空间需要在 manifest 里声明权限。

## 2. 插件 Manifest

文件名为 `plugin.json`，放在插件目录根部。

```json
{
  "protocol": "0.1",
  "id": "exiftool-provider",
  "name": "ExifTool Provider",
  "version": "0.1.0",
  "runtime": {
    "command": ["python", "-m", "af_exiftool"],
    "cwd": ".",
    "platforms": ["windows", "macos", "linux"]
  },
  "capabilities": {
    "provider.extract": { "match": { "kinds": ["image"], "mimes": ["image/*"] }, "timeout_ms": 10000 },
    "provider.thumbnail": { "match": { "extensions": ["png","jpg","webp","heic"] }, "timeout_ms": 20000 }
  },
  "permissions": {
    "fs.read": "asset",
    "fs.write_sidecar": false,
    "network": false,
    "metadata.write": ["exif.*", "xmp.*", "x.exiftool-provider.*"]
  },
  "limits": { "max_concurrency": 4, "max_memory_mb": 512 }
}
```

**能力类型（v0 仅前三种）：**

| 能力 | 作用 | 执行方式 |
|---|---|---|
| `provider.extract` | 读取元数据 | 同步，短任务 |
| `provider.thumbnail` | 生成缩略图 | 长任务，输出文件 |
| `analyzer.run` | 去重哈希、嵌入、标注 | 长任务，可批量 |
| `action.run` | 批量转换、重命名 | v1 |
| `view.render` | 面板展示 | v1，先只定键值表和文本 |

`fs.read: "asset"` 表示插件只能读取核心传给它的路径，沙箱细节留到后续。

## 3. 传输与方法

**传输：** JSON-RPC 2.0，通过子进程的 stdio，使用按行分隔的 JSON（NDJSON）。选择它的原因是可读，也可以在语义上与 MCP 对齐。

**生命周期：**

```json
// core -> plugin
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{
  "protocol":"0.1","core_version":"0.1.0",
  "paths":{"cache_dir":"...","temp_dir":"..."}}}
// plugin -> core
{"jsonrpc":"2.0","id":1,"result":{"protocol":"0.1","ready":true}}
```

**核心调用插件的方法：**

```json
// provider.extract：返回命名空间化的元数据
{"method":"provider.extract","params":{"asset_id":"01H...","path":"D:/a.png","mime":"image/png"}}
// result
{"metadata":{"exif":{"ImageWidth":1024},"x.exiftool-provider":{"raw_ok":true}}}

// provider.thumbnail：不传字节，输出到核心指定的路径
{"method":"provider.thumbnail","params":{"asset_id":"...","path":"...","size":256,
  "out_path":"<cache>/thumbs/ab/<hash>_256.webp","format":"webp"}}
// result
{"out_path":"...","width":256,"height":171}

// analyzer.run：批量，带进度
{"method":"analyzer.run","params":{"task":"phash","items":[{"asset_id":"...","path":"..."}]}}
// result
{"results":[{"asset_id":"...","vectors":{"phash64":"a1b2..."}}]}
```

**通用通知和请求：**

| 方法 | 方向 | 说明 |
|---|---|---|
| `$/progress` | 插件到核心（通知） | `{token, done, total, message}` |
| `$/cancel` | 核心到插件（通知） | `{id}`，插件应尽快终止该请求 |
| `log` | 插件到核心（通知） | `{level, message}` |
| `shutdown` | 核心到插件（请求） | 宽限期后核心强制结束进程 |

**核心作为 MCP server 暴露的工具（给 Agent 和外部脚本）：**
`search_assets(query, filters, limit)`、`get_asset(id)`、`tag_assets(ids, add, remove)`、`list_collections()`、`export_assets(ids, dest, format)`。

**约定：**
- 大数据只传路径，不传字节。
- 所有路径必须是绝对路径，使用 UTF-8。
- 时间使用 ISO 8601，尺寸用像素，评分用 0–5 整数。

## 4. 错误与稳定性规则

**错误码（JSON-RPC `error.code`）：**

| 码 | 含义 | 核心处理 |
|---|---|---|
| -32001 | 文件不可读或已不存在 | 标记 `missing`，不重试 |
| -32002 | 格式不支持 | 跳过，记录一次，不再调度该插件 |
| -32003 | 超时 | 终止该请求，最多重试 1 次 |
| -32004 | 权限不足 | 记录并停用该能力 |
| -32005 | 资源不足 | 降低并发后重试 |
| -32006 | 取消 | 正常结束，不记错误 |

**稳定性约束：**
- **进程隔离：** 每个插件一个子进程，崩溃不影响核心。核心用指数退避重启，连续失败 3 次后停用并通知用户。
- **超时：** 每个能力声明超时，核心强制执行，没有无限等待。
- **返回校验：** 核心用 JSON Schema 校验返回值，非法数据丢弃，不写入数据库。
- **写入隔离：** 插件不直接写 `core.db`。所有写入都由核心完成，并且检查命名空间权限。
- **幂等：** 同一 `asset_id` 加 `content_hash` 重复调用应得到相同结果，核心可以安全重试。
- **缓存键：** 派生数据以 `content_hash` 加插件版本为键，插件升级后自动失效。

**版本规则：** 协议版本为 `major.minor`。在 `0.x` 阶段不保证兼容；`1.0` 之后，同 major 内只允许新增可选字段，核心必须忽略未知字段。握手时双方取共同支持的最高版本。

## 5. 用两个插件验证

**插件 A：`exiftool-provider`（同步、小数据）**
- 验证 `provider.extract` 的命名空间写入和权限检查。
- 用测试库（建议 5 万张，含重命名、移动、损坏文件、PNG 文本块）检验身份规则。

**插件 B：`phash-analyzer`（长任务、批量、可取消）**
- 验证 `$/progress`、`$/cancel`、超时和崩溃重启。
- 故意杀掉插件进程和返回非法 JSON，确认核心能降级。

**通过标准（v0）：**
1. 扫描 5 万张图片后，重复扫描只耗时数秒（增量检测生效）。
2. 杀掉任一插件，核心和 UI 不卡顿，任务可恢复。
3. 删除全部缩略图和向量库后，可以完整重建，且 `core.db` 不丢数据。
4. 一个用 Python 写的第三方风格插件，只读 manifest 和本文档就能接入。

**未决问题，建议你先拿主意：**
- 哈希算法：blake3 速度快，但某些工具链默认用 SHA-256，是否需要两者都存。
- 大文件（视频、3D 工程）是否做全文件哈希，还是采用分块或采样哈希。
- `x.<plugin>.*` 数据在插件卸载后是保留还是清理。

如果你同意这个方向，下一步我可以帮你把它转成 JSON Schema 文件和一份 Python 参考宿主（插件加载、握手、超时、取消），用来跑通上面的两个测试插件。