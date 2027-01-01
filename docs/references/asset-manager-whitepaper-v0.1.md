# 设计师资产管理应用白皮书(草案 v0.1)

> 状态:讨论稿。名称暂缺,下文以"本应用"指代。日期:2026-12-31。
> 范围:产品定位、需求、架构、数据模型、插件与 MCP 协议、相似度、版本管理、路线图、风险与待决问题。

---

## 1. 背景与定位

### 1.1 起因
作者在实际使用中接触了三个项目,各自覆盖资产管理的一个层面:

| 项目 | 层面 | 值得借鉴 | 局限 |
|---|---|---|---|
| Arke | 文件系统层 | 基础设施稳固:UI 线程与 IO 分离、自有增量索引、大目录和批量操作快 | 本质是 Explorer 的替代前端,没有资产语义;明确不提供插件系统;0.x 阶段,1.0 前不接受 PR;AGPL-3.0 |
| digiKam | 元数据与数据库层 | 多种过滤、评分与分类、相似度去重、批处理、多数据库(SQLite/MariaDB/PostgreSQL)、DPlugins 插件体系 | Qt/C++ 技术栈,插件开发门槛高;界面偏重;面向摄影师 |
| AfterFrame | Agent 与现代 UI 层 | 本地优先、catalog 与原图分离、MCP 接口、现代界面、设备端人脸识别 | 较新,面向摄影,Windows 成熟度待验证 |

### 1.2 定位
**以可组合查询为中心的本地优先资产库。** 评分、相似度、版本关系是一等公民;能力通过插件扩展;人和 AI Agent 通过同一套 API 操作同一个库。

### 1.3 目标用户
不同领域的设计师(摄影、平面、UI、3D/建筑可视化等)。共同诉求:资产量大、命名混乱、版本散落、需要快速筛选和复用。领域差异通过插件吸收,不进入核心。

### 1.4 非目标
- 不是文件管理器(不做分栏、标签页、右键菜单替代)。
- 不是版本控制系统(不保存差异和历史快照)。
- 不是图像编辑器(编辑能力留给插件或外部软件)。
- 不是云服务(v0 仅本地,单用户)。

---

## 2. 需求

1. **稳固的基础设施,支持插件**(借鉴 Arke):增量索引、后台任务、崩溃隔离。
2. **多种可组合的过滤方式,方便的评分与分类**(借鉴 digiKam)。
3. **MCP 支持与现代 UI**(借鉴 AfterFrame)。
4. **解决设计师常见痛点:相似度与版本管理。**
5. **以资源效率和稳定性为首要质量目标**;技术栈熟悉度为次要考量。

---

## 3. 设计原则

1. **原文件永不被修改。** 所有派生数据可丢弃、可重建。
2. **资产身份由内容决定,位置只是属性。** 移动和重命名不丢数据。
3. **核心不含领域逻辑。** 领域能力全部通过插件提供。
4. **API 先行。** UI、MCP、脚本共用同一套查询和操作接口。
5. **进程隔离。** 插件崩溃不能拖垮核心。
6. **建议而非静默修改。** 自动检测的结果(版本、相似)以建议呈现,用户确认后生效。
7. **互通优先。** 评分、标签写入 XMP sidecar,允许导入 digiKam 库。

---

## 4. 总体架构

```
+-------------------+   +-------------------+   +----------------+
| UI 客户端          |   | MCP 客户端/Agent   |   | 脚本/CLI        |
| (Tauri+Next.js /  |   |                   |   |                |
|  GPUI 原型)        |   |                   |   |                |
+---------+---------+   +---------+---------+   +--------+-------+
          \                       |                      /
           +----------- 统一 API(本地 IPC / MCP) --------+
                                  |
                        +---------+---------+
                        |  核心 (daemon)     |
                        |  扫描 / 索引 /     |
                        |  查询引擎 / 任务队列 |
                        |  插件宿主 / 事件总线 |
                        +----+----------+----+
                             |          |
                  +----------+--+   +---+-----------+
                  | core.db     |   | 派生数据        |
                  | (SQLite)    |   | thumbs/ vectors|
                  +-------------+   +---------------+
                             |
              JSON-RPC over stdio(每个插件一个子进程)
         +-----------+-----------+------------+
         | provider  | analyzer  | action/view |
         +-----------+-----------+------------+
```

**技术选型(待验证):**
- 核心:Rust 优先(内存安全、可预测性、资源效率);热点路径包括扫描、哈希、解码、缩略图。允许调用 LibRaw、exiftool、FFmpeg 等成熟外部程序,不强求纯 Rust。
- 插件:任意语言;Python 用于分析、AI、批处理。
- UI:先以 Tauri + React.js 验证交互。
- 数据库:SQLite 起步,保留迁移到 PostgreSQL 的可能;使用迁移工具管理 schema。

---

## 5. 核心数据模型

```sql
-- core.db
assets(
  id TEXT PRIMARY KEY,                 -- ULID
  content_hash TEXT NOT NULL,          -- 'blake3:<hex>'
  size INTEGER, mime TEXT,
  kind TEXT,                           -- image|model3d|font|video|audio|doc|other
  rating INTEGER CHECK(rating BETWEEN 0 AND 5) DEFAULT 0,
  flag TEXT CHECK(flag IN ('none','pick','reject')) DEFAULT 'none',
  color_label TEXT,
  created_at, updated_at
);
locations(asset_id, path TEXT UNIQUE, mtime_ns INTEGER, size INTEGER,
          status TEXT);                -- present|missing
metadata(asset_id, ns TEXT, key TEXT, value JSON, source TEXT,
         PRIMARY KEY(asset_id, ns, key));
tags(id, name, color, parent_id);
asset_tags(asset_id, tag_id);
collections(id, name, kind, query JSON);   -- manual|smart
collection_items(collection_id, asset_id, position);
asset_relations(from_asset, to_asset, type, confidence REAL, source TEXT,
                status TEXT,               -- suggested|confirmed|rejected
                PRIMARY KEY(from_asset,to_asset,type));
stacks(id, name, primary_asset);
stack_items(stack_id, asset_id, position);
jobs(id, plugin, method, asset_id, state, progress, error, created_at);
```

**身份规则:**
1. 先比较 size + mtime_ns,未变化则跳过。
2. 变化后才计算 content_hash。
3. 同哈希出现在新路径、旧路径消失 → 移动,只更新 locations。
4. 同哈希出现在新路径、旧路径仍在 → 副本,新增 location。

**元数据命名空间:** `core.*`(核心)、`exif.*`/`iptc.*`/`xmp.*`(标准)、`user.*`(用户)、`x.<plugin-id>.*`(插件私有)。插件只能写自己的命名空间,写其他命名空间需在 manifest 声明权限。

**派生数据**(可删除重建):缩略图 `thumbs/<hash前缀>/<content_hash>_<size>.webp`;相似度数据 `vectors.db`,键为 content_hash + 模型名。

配套的 JSON Schema(draft 2020-12)已单独生成,涵盖 Asset、Location、MetadataEntry、Tag、Collection、Job 等定义;本草案新增的评分字段、关系表、堆叠表待补入。

---

## 6. 可组合过滤

所有过滤使用同一个 JSON 查询树(AST),供 UI 过滤面板、智能集合和 MCP 共用。

```json
{"and":[
  {"field":"kind","op":"eq","value":"image"},
  {"field":"rating","op":"gte","value":4},
  {"or":[{"field":"tag","op":"in","value":["logo","icon"]},
         {"field":"exif.Make","op":"eq","value":"Canon"}]},
  {"not":{"field":"flag","op":"eq","value":"reject"}},
  {"similar_to":{"asset_id":"01H...","max_distance":8}}
]}
```

- 核心把 AST 编译为 SQL。
- 可用字段由插件通过 manifest 注册(名称、类型、操作符),新领域的字段自动出现在过滤器中。
- 分面计数与查询共用同一路径,实现"边过滤边看数量"。
- 保存的查询即智能集合。

### 评分与分类
- 评分(0-5)、旗标(pick/reject)、颜色标签是 assets 上的一等列,带索引,支持键盘批量操作。
- 同步写入 XMP sidecar(如 xmp:Rating、xmp:Label)。
- 标签为层级树,另支持互斥分类(如"项目""状态")。

---

## 7. 相似度

三层分离,均由 analyzer 插件提供:

| 层级 | 方法 | 解决的问题 | 成本 |
|---|---|---|---|
| 完全重复 | 内容哈希 | 同一文件的副本 | 极低 |
| 近似重复 | 感知哈希(pHash/dHash) | 同一设计的不同尺寸、格式、压缩 | 低 |
| 语义相似 | 图像嵌入 + 向量索引 | 风格相近、同类素材 | 较高,可选 |

- 结果写入 vectors.db 和 `similarity_groups(group_id, asset_id, layer, distance)`。
- UI 可折叠相似项、仅显示代表图。
- `similar_to` 是查询 AST 的谓词,可与评分、标签等自由组合。

---

## 8. 版本管理(关系与堆叠)

### 8.1 范围决定
- **做:** 资产之间的关系、版本堆叠、"当前版本"标记、自动建议与人工确认。
- **不做:** 文件差异、历史快照、恢复旧内容。若将来需要,作为可选插件(如引用 Git,或硬链接到内容寻址快照目录),不进入核心。

### 8.2 结构
- `asset_relations`:type 取 `version_of`、`derived_from`、`export_of`、`variant_of`;含 confidence、source、status(suggested/confirmed/rejected)。
- `stacks` + `stack_items`:一个堆叠对应一个逻辑作品,`primary_asset` 指向当前版本,`position` 表示顺序。
- 网格中一个堆叠显示为一张,可展开查看所有版本。

### 8.3 自动检测(产生"建议")
信号来源:文件名模式(`_v2`、`_final`、日期后缀)、修改时间顺序、相似度(例如 PSD 与其 PNG 导出)、同目录与命名前缀。每条建议带 confidence 与依据,由用户确认后才变为 confirmed。被拒绝的建议保留 rejected 状态,避免反复提示。

### 8.4 可读性交给 AI
版本"可读性"(这一版改了什么、为什么)不放进核心数据结构,而是由 analyzer 插件生成并存入 `x.<plugin>.*` 命名空间,例如:
- 版本摘要(基于相似度差异、元数据差异、文件名与时间线);
- 堆叠的自动命名与"当前版本"推荐;
- 变更说明草稿,由用户采纳后写入 `user.note`。

核心只保证结构正确(关系、顺序、状态);AI 输出始终标记来源,可被忽略或覆盖。MCP 暴露 `get_stack`、`suggest_relations` 等工具,让 Agent 参与整理。

---

## 9. 插件与协议

### 9.1 传输
JSON-RPC 2.0,通过子进程 stdio,按行分隔 JSON(NDJSON),语义与 MCP 对齐。大数据只传路径,不传字节;路径一律为 UTF-8 绝对路径。

### 9.2 Manifest(plugin.json)示例
```json
{
  "protocol": "0.1",
  "id": "exiftool-provider",
  "version": "0.1.0",
  "runtime": {"command": ["python","-m","af_exiftool"], "cwd": "."},
  "capabilities": {
    "provider.extract":   {"match": {"kinds":["image"]}, "timeout_ms": 10000},
    "provider.thumbnail": {"match": {"extensions":["png","jpg","webp","heic"]}, "timeout_ms": 20000}
  },
  "fields": [{"name":"exif.Make","type":"string","ops":["eq","in"]}],
  "permissions": {"fs.read":"asset","fs.write_sidecar":false,"network":false,
                  "metadata.write":["exif.*","x.exiftool-provider.*"]},
  "limits": {"max_concurrency":4,"max_memory_mb":512}
}
```

### 9.3 能力类型
| 能力 | 作用 | 阶段 |
|---|---|---|
| provider.extract | 读取元数据 | v0 |
| provider.thumbnail | 生成缩略图 | v0 |
| analyzer.run | 哈希、嵌入、标注、版本建议 | v0 |
| action.run | 批量转换、重命名、导出 | v1 |
| view.render | 面板展示(先限键值表、文本) | v1 |

### 9.4 通用方法
`initialize`、`shutdown`(请求);`$/progress`、`$/cancel`、`log`(通知)。

### 9.5 核心对外的 MCP 工具(草案)
`search_assets(query, limit)`、`get_asset(id)`、`tag_assets(ids, add, remove)`、`rate_assets(ids, rating, flag)`、`list_collections()`、`get_stack(id)`、`suggest_relations(ids)`、`confirm_relation(from,to,type)`、`export_assets(ids, dest, format)`。

### 9.6 错误与稳定性
| 码 | 含义 | 核心处理 |
|---|---|---|
| -32001 | 文件不可读/不存在 | 标记 missing,不重试 |
| -32002 | 格式不支持 | 跳过并记录一次 |
| -32003 | 超时 | 终止,最多重试 1 次 |
| -32004 | 权限不足 | 记录并停用该能力 |
| -32005 | 资源不足 | 降并发后重试 |
| -32006 | 取消 | 正常结束 |

约束:每插件一个子进程,崩溃后指数退避重启,连续失败 3 次停用;超时由核心强制;返回值经 JSON Schema 校验;插件不直接写数据库,由核心代写并检查命名空间权限;调用幂等;派生数据以 content_hash + 插件版本为缓存键。

版本规则:`major.minor`;0.x 不保证兼容;1.0 后同 major 内只增可选字段,核心忽略未知字段;握手时取双方共同支持的最高版本。

---

## 10. 路线图

| 里程碑 | 内容 | 验收标准 |
|---|---|---|
| M0 规范 | 数据模型、查询 AST、插件协议、JSON Schema | 文档评审通过 |
| M1 图片基础 | 扫描、增量索引、SQLite、exiftool 与缩略图插件、查询 AST、评分/旗标/标签、完全与近似重复 | 5 万张测试库增量重扫仅需数秒;杀掉任一插件核心不卡顿;删除全部派生数据后可完整重建 |
| M2 Agent 与 UI | MCP server、Tauri 客户端、GPUI 网格原型与基准对比 | 基准数据支持选型决策 |
| M3 版本与相似扩展 | 关系与堆叠、文件名与相似度建议、AI 摘要插件、语义相似 | 建议准确率可接受,用户可确认/拒绝 |
| M4 领域扩展 | 3D(Blender/SketchUp 缩略图)、字体、设计稿等 | 不改核心即可接入 |

**测试数据集:** 约 5 万张图片,含重命名、移动、损坏文件、PNG 文本块、多版本导出、近似重复。

---

## 11. 风险

| 风险 | 缓解 |
|---|---|
| 范围蔓延,成为"完整 DAM" | M1 严格限定图片、查询、评分、重复检测 |
| 版本管理滑向 VCS | 白皮书明确边界,快照作为可选插件 |
| GPUI 版本变动 | 固定版本;UI 与核心通过 API 解耦,可替换 |
| 插件依赖差异大(Blender、CUDA) | 子进程隔离 + manifest 声明运行时 |
| 许可证污染 | 对 Arke(AGPL-3.0)、digiKam(GPL)只借鉴思路,不复制代码 |
| 数据迁移不可逆 | 从第一天使用迁移工具;XMP sidecar 保证可退出 |
| 纯 Rust RAW/格式支持不全 | provider 允许调用 LibRaw、exiftool、FFmpeg |

---

## 12. 待决问题

1. 哈希:是否同时存 blake3 与 SHA-256?大文件(视频、3D 工程)用全量哈希还是分块/采样?
2. 插件卸载后,`x.<plugin>.*` 数据保留还是清理?
3. 核心用 Rust,还是 Python 先行、热点后置换为 Rust?
4. UI:Tauri 与 GPUI 的选型基准如何设定?`view` 插件的复杂面板如何承载?
5. 查询 AST 的字段注册与类型系统细节;全文搜索用 FTS5 还是外部索引。
6. 命名;许可证(自有代码)选择。
7. 版本建议的置信度阈值与 UI 呈现方式。

---

## 13. 参考
- Arke(Koimsurai/Arke):文件管理器,含集成 API 文档。
- digiKam 文档:数据库设置、插件设置、功能列表。
- AfterFrame(YIWANG3/AfterFrame):本地优先照片库,支持 MCP。
- Model Context Protocol、JSON-RPC 2.0、JSON Schema 2020-12。
