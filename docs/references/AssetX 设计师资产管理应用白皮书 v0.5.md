# assetX 设计师资产整理查看系统白皮书(草案 v0.5)

> 状态:讨论稿。暂定名称 assetX。日期:2027-01-02。本版用于指导原型开发,开发范围见第 12 节。
> 变更(v0.4 → v0.5):定位调整为个人设计师的资产整理查看系统,明确与完整 DAM 的边界;默认不写 XMP、不生成 sidecar;暂不考虑 GPUI;新增 `set` 记录,收藏集随 `.assetx.jsonl` 保存;`asset` 记录改以文件名为键;补充原地修改的身份规则;新增第 12 节「原型开发范围」;待决问题拆分为已决定与未决定。
> 变更(v0.3 → v0.4):新增第 10 节「界面与工作区」(单行顶栏、可拖放子窗口、资产集、瀑布流网格);引入「资产集」概念并补充数据模型、查询 AST、MCP 工具;视图注册表提前到首个界面版本;后续章节顺延并修正小节编号。
> 变更(v0.2 → v0.3):便携层由 Markdown 改为 JSONL(`.assetx.jsonl`),采用"追加 + 墓碑 + 定期压缩";新增记录类型 folder/asset/rel/del;手工编辑降为导入/修复路径;删除表格转义与 Markdown 相关假设。
> 变更(v0.1 → v0.2):新增第 5 节「混合存储架构」;修订设计原则 1 和 7;身份哈希与哈希迁移;`folders`/`hash_history` 表;路线图 M1 加入单向导出。
> 范围:产品定位、需求、架构、界面、数据模型、插件与 MCP 协议、相似度、版本管理、路线图、风险与待决问题。

---

## 1. 背景与定位

### 1.1 起因

作者在实际使用中接触了三个项目,各自覆盖资产管理的一个层面:

| 项目       | 层面               | 值得借鉴                                                                                         | 局限                                                                                         |
| ---------- | ------------------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Arke       | 文件系统层         | 基础设施稳固:UI 线程与 IO 分离、自有增量索引、大目录和批量操作快                                 | 本质是 Explorer 的替代前端,没有资产语义;明确不提供插件系统;0.x 阶段,1.0 前不接受 PR;AGPL-3.0 |
| digiKam    | 元数据与数据库层   | 多种过滤、评分与分类、相似度去重、批处理、多数据库(SQLite/MariaDB/PostgreSQL)、DPlugins 插件体系 | Qt/C++ 技术栈,插件开发门槛高;界面偏重;面向摄影师                                             |
| AfterFrame | Agent 与现代 UI 层 | 本地优先、catalog 与原图分离、MCP 接口、现代界面、设备端人脸识别                                 | 较新,面向摄影,Windows 成熟度待验证                                                           |

### 1.2 定位

**让设计师用最直觉的方式定位到自己的资产。** assetX 是一套本地优先的资产整理查看系统,目标是把"整理"和"查看"做完善。可组合查询是底层能力,评分、相似度、版本关系是一等公民;能力通过插件扩展;人和 AI Agent 通过同一套 API 操作同一个库。

直觉定位指同一份资产库上的几条互通路径,用户不需要先学查询语法:

| 用户记得什么 | 定位方式 |
| --- | --- |
| 大概长什么样 | 瀑布流浏览、相似图 |
| 属于哪个项目或拍摄 | 资产集及其简介 |
| 名字、标签、说明里的几个字 | 全局搜索 |
| 打过分、什么格式、什么时间 | 过滤器 |
| 是某个文件的另一版 | 版本堆叠与关系 |

### 1.3 目标用户

不同领域的设计师(摄影、平面、UI、3D/建筑可视化等)。共同诉求:资产量大、命名混乱、版本散落、需要快速筛选和复用。领域差异通过插件吸收,不进入核心。

### 1.4 非目标

- 不是文件管理器(不做文件系统分栏浏览、标签页、右键菜单替代)。工作区的子窗口分割和双资产集对比展示的是资产视图,不属于此类。
- 不是版本控制系统(不保存差异和历史快照)。
- 不是图像编辑器(编辑能力留给插件或外部软件)。
- 不是云服务(v0 仅本地,单用户)。
- 不是完整的 DAM。

### 1.5 与完整 DAM 的边界

通常所说的数字资产管理(DAM)除了存储、组织和检索,还覆盖权限控制、审批、分发和归档等整个生命周期,多面向团队与企业。

| 范围 | 内容 |
| --- | --- |
| 核心做完善 | 导入索引、资产集、标签评分、搜索过滤、浏览对比、相似与版本整理 |
| 以后可由插件实现 | 导出与分发、批量转换、版权信息记录、外部库导入、归档 |
| 现阶段不做 | 多人协作、账号权限、审批流、在线分享门户、富媒体资产的长期维护 |

插件部分是可能性,不是版本承诺。

---

## 2. 需求

0. **直觉定位:** 常用查找不超过两三步,不要求记住目录结构或查询语法。
1. **稳固的基础设施,支持插件**(借鉴 Arke):增量索引、后台任务、崩溃隔离。
2. **多种可组合的过滤方式,方便的评分与分类**(借鉴 digiKam)。
3. **MCP 支持与现代 UI**(借鉴 AfterFrame)。
4. **解决设计师常见痛点:相似度与版本管理。**
5. **以资源效率和稳定性为首要质量目标**;技术栈熟悉度为次要考量。

---

## 3. 设计原则

1. **原文件默认不被修改。** 所有派生数据可丢弃、可重建。向原文件内嵌元数据(XMP)是按格式、按用户授权的可选项,默认关闭。
2. **资产身份由内容决定,位置只是属性。** 移动和重命名不丢数据。
3. **核心不含领域逻辑。** 领域能力全部通过插件提供。
4. **API 先行。** UI、MCP、脚本共用同一套查询和操作接口。
5. **进程隔离。** 插件崩溃不能拖垮核心。
6. **建议而非静默修改。** 自动检测的结果(版本、相似)以建议呈现,用户确认后生效。
7. **互通与可退出。** 默认不向原文件写入任何内容,也不生成 `.xmp` sidecar。用户主动开启后,可内嵌的格式写入文件,专有 RAW 写 sidecar。整理结果保存在数据库,并导出到目录内的 `.assetx.jsonl`;以后可通过插件导入 digiKam 等外部库。

---

## 4. 总体架构

```
+-------------------+   +-------------------+   +----------------+
| UI 客户端          |   | MCP 客户端/Agent   |   | 脚本/CLI        |
| (Tauri+React)     |   |                   |   |                |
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
- 数据库:SQLite。
- 已确定:Rust + Tauri。原型阶段核心以独立 crate 形式跑在 Tauri 进程内,接口保持与界面无关,以后再拆为 daemon。

---

## 5. 混合存储架构

### 5.1 三层职责

| 层          | 载体                                   | 职责                                                                     | 真理来源地位                        |
| ----------- | -------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------- |
| 热层        | 中心数据库(SQLite WAL)                 | 高吞吐读写、复杂查询、全文与向量索引、事务                               | 运行期唯一主控                      |
| 温层/便携层 | 目录内单文件 `.assetx.jsonl`           | 目录语义、双向核对与迁移、Agent 可直接读取的上下文、脱离数据库的便携存根 | 由数据库异步落盘;外部修改经导入回流 |
| 原子层      | 内嵌 XMP 或 `.xmp` sidecar             | 单文件迁移时的最小元数据闭环(评分、标签、描述),与第三方软件互通          | 默认关闭,用户开启后按格式写入       |

### 5.2 `.assetx.jsonl` 格式

每行一个紧凑 JSON 对象,以 `t` 字段区分记录类型。文件的目的是**双向核对与迁移**,不以人工阅读为目标;需要查看时由应用按需渲染为表格视图(只读,不落盘)。

```jsonl
{"t":"folder","schema_ver":"1.3","folder_uuid":"550e8400-...","title":"2026年10月川西秋色摄影","location":"四川省甘孜藏族自治州","tags":["川西","秋色"],"summary":"国庆期间在鱼子西、新都桥拍摄...","rev":3,"updated_at":"2026-10-08T18:30:00+08:00"}
{"t":"asset","name":"DSC00101.ARW","hash":"blake3:9a8b...","rating":5,"flag":"pick","tags":["贡嘎雪山","日照金山"],"caption":"清晨金色阳光洒在雪山主峰上","xmp_state":"none","sets":["01J9..."],"rev":2,"updated_at":"2026-10-08T18:25:10+08:00","ext":{}}
{"t":"rel","from":"blake3:1f2e...","to":"blake3:9a8b...","type":"export_of","status":"confirmed","confidence":0.97,"rev":1}
{"t":"set","set_id":"01J9...","kind":"manual","name":"展览海报定稿","summary":"展览主视觉的最终版本","rev":1,"updated_at":"2027-01-02T10:00:00+08:00"}
{"t":"del","target":"asset","key":"DSC00099.ARW","rev":4}
```

记录类型:

| t      | 含义                                                                            | 键              |
| ------ | ------------------------------------------------------------------------------- | --------------- |
| folder | 目录头(通常第一行),含 `folder_uuid`、标题、位置、标签、`summary`                | folder_uuid     |
| asset  | 文件记录:哈希、评分、旗标、标签、说明、所属收藏集、XMP 状态、`ext`             | name(NFC 文件名) |
| set    | 收藏集:名称、简介、类型;智能收藏集另存 `query`                                 | set_id          |
| rel    | 关系:`version_of`/`derived_from`/`export_of`/`variant_of`,含 status、confidence | from+to+type    |
| del    | 墓碑:`target` 指明类型,`key` 指明键                                             | 同被删记录      |

规则:

1. **编码:** UTF-8、无 BOM、LF 换行;每行一个紧凑 JSON 对象,不做换行排版。
2. **无需转义约定:** 分隔符、逗号、换行均由 JSON 处理;`tags` 为数组,不限制字符。
3. **追加与合并:** 新记录直接追加。同一键出现多行时 `rev` 最大者有效;`del` 表示删除。`rev` 相同时以 `updated_at` 较新者为准。
4. **压缩:** 空闲时通过"临时文件 + 原子重命名"合并历史行并清除墓碑;触发条件为文件中有效记录与总行数之比低于阈值(阈值待定)。
5. **容错:** 逐行解析;坏行记录警告并跳过;末行若因崩溃被截断则丢弃,不影响之前的记录。
6. **未知内容保留:** 不认识的 `t` 类型和字段在读-改-写时原样保留;插件私有数据放在 `ext`(键为 `x.<plugin-id>`)。
7. **校验:** 每行用 JSON Schema 校验(`assetx-jsonl.v0.schema.json`,在原型步骤 P1 编写或按本版更新)。
8. **哈希:** 存完整 `blake3:<64位十六进制>`,用于重连和核对;不采用 `xxh64` 作身份依据。
9. **文件名规范化:** 比较前统一为 Unicode NFC。
10. **手工编辑:** 不作为一等输入路径。手工修改视为"导入/修复",需通过 Schema 校验,按 `rev` 合并。
11. **收藏集落盘:** 名称或简介编辑完成(确认或失去焦点)后写入,不逐字写。手工收藏集写到每个含其成员的目录;智能收藏集写到资产库各根目录。多处副本按 `set_id` + `rev` 取最新。

### 5.3 行的匹配与目录追踪

- **记录匹配:** 先按文件名匹配;原文件名消失且出现同哈希的新文件名,视为改名。同一目录内内容相同、名称不同的文件各保留一条记录,评分与标签随内容共享。
- **目录追踪:** 以 `folder_uuid` 重连数据库索引,目录改名或移动不丢数据。
- **目录复制:** 若发现 `folder_uuid` 已绑定到另一个仍存在的路径,判定为副本,分配新 UUID 并记录 `copied_from`。
- 数据库新增 `folders(uuid, path, copied_from, title, summary, updated_at)`。

### 5.4 哈希与内嵌写入

- 身份哈希保持 `blake3`(第 6 节),在 `.assetx.jsonl` 中存完整值。不采用 `xxh64` 作为身份依据。
- 默认不写原文件。以下只在用户开启内嵌后适用:内嵌 XMP 会改变文件内容与哈希。应用自己写入后,记录 `hash_history(asset_id, prev_hash, new_hash, reason, at)`,并标记该变化来自本应用,不触发重新分析、不破坏版本关系。
- 开启后的写入方式沿用 Lightroom Classic 的通行做法:JPEG、TIFF、PSD、DNG、PNG 写入文件内;专有 RAW 使用 `.xmp` sidecar;视频不写入。
- 哈希只用 `blake3`,不另存 SHA-256。大文件同样做全量流式哈希(可多线程),放在后台任务;不用采样哈希作身份依据。

### 5.5 同步与冲突

- 运行期 DB-first;变更经防抖队列批量落盘到 `.assetx.jsonl`,用户开启 XMP 写入时同步 XMP。
- 外部修改回流:监听 mtime 与内容哈希,解析后与数据库按 `rev` 比较。数据库在上次落盘之后又有变更时,提示冲突,不静默覆盖。写入来源打标记以避免回环。
- 大目录:记录数超过阈值时拆分到 `.assetx.d/` 分片(阈值待定)。追加写入使单次变更的 I/O 保持较小。

### 5.6 分阶段落地

| 阶段 | 内容                                                                      |
| ---- | ------------------------------------------------------------------------- |
| M1   | 数据库为唯一来源;**单向导出** `.assetx.jsonl`(追加+压缩);不写 XMP             |
| M2   | `.assetx.jsonl` → 数据库的反向导入与修复,带 `rev` 与冲突提示              |
| M4   | 可选的 XMP 内嵌与 sidecar(默认关闭),配合 `hash_history`                     |

### 5.7 待验证假设

- 点开头文件名在目标平台的同步、备份和资源管理器中的行为需要实测。
- JSONL 因重复键名,Token 开销高于紧凑表格;若 Agent 读取成本成为问题,再评估紧凑数组形式或按需渲染。

---

## 6. 核心数据模型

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
collections(id, name, kind, query JSON, summary TEXT, rev INTEGER, updated_at);   -- manual|smart
collection_items(collection_id, asset_id, position);
asset_relations(from_asset, to_asset, type, confidence REAL, source TEXT,
                status TEXT,               -- suggested|confirmed|rejected
                PRIMARY KEY(from_asset,to_asset,type));
stacks(id, name, primary_asset);
stack_items(stack_id, asset_id, position);
jobs(id, plugin, method, asset_id, state, progress, error, created_at);
folders(uuid TEXT PRIMARY KEY, path TEXT, copied_from TEXT,
        title TEXT, summary TEXT, summary_ai TEXT, updated_at);   -- 与 folder 记录对应
hash_history(asset_id, prev_hash, new_hash, reason, at);  -- 应用自写入导致的哈希变化
```

**资产集:** 界面层对两类集合的统一称呼,不新增表。

| 类型   | 来源                        | 名称与简介                       | 成员                  |
| ------ | --------------------------- | -------------------------------- | --------------------- |
| 目录集 | `folders`                   | folder 记录的 `title`、`summary` | 目录内文件            |
| 收藏集 | `collections`(manual/smart) | `name`、`summary`                | 手工添加,或由查询得出 |

**简介来源:** 用户与 AI 并存。`summary` 只由用户编辑(可采纳 AI 草稿);AI 生成内容单独存放(目录集用 `summary_ai`,插件数据用 `x.<plugin-id>.*`),界面标明来源,不覆盖用户内容。

删除资产集不删除任何原文件。目录集在界面上的删除只是移出资产库索引。

**身份规则:**

1. 先比较 size + mtime_ns,未变化则跳过。
2. 变化后才计算 content_hash。
3. 同哈希出现在新路径、旧路径消失 → 移动,只更新 locations。
4. 同哈希出现在新路径、旧路径仍在 → 副本,新增 location。
5. 同一路径、哈希变化(设计师修改后原地保存)→ 仍是同一资产:更新 content_hash,记录 `hash_history(reason='edited')`,保留评分、标签和收藏集归属,重新生成缩略图。若该资产还有其他副本,则拆成新资产并复制这些元数据。

**元数据命名空间:** `core.*`(核心)、`exif.*`/`iptc.*`/`xmp.*`(标准)、`user.*`(用户)、`x.<plugin-id>.*`(插件私有)。插件只能写自己的命名空间,写其他命名空间需在 manifest 声明权限。

**派生数据**(可删除重建):缩略图 `thumbs/<hash前缀>/<content_hash>_<size>.webp`;相似度数据 `vectors.db`,键为 content_hash + 模型名。

配套的 JSON Schema(draft 2020-12)已单独生成,涵盖 Asset、Location、MetadataEntry、Tag、Collection、Job 等定义;评分字段、关系表、堆叠表和 `set` 记录需在原型开发时补入。

---

## 7. 可组合过滤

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
- 资产集归属是查询条件:`{"field":"set","op":"in","value":["<folder_uuid 或 collection_id>"]}`,可与评分、标签、相似度组合。

### 评分与分类

- 评分(0-5)、旗标(pick/reject)、颜色标签是 assets 上的一等列,带索引,支持键盘批量操作。
- 仅当用户开启时写入 XMP(如 xmp:Rating、xmp:Label)。
- 全文搜索用 SQLite FTS5 的 trigram 分词器,支持中文子串匹配;少于 3 个字符的查询无法走 `MATCH`,回退到 `LIKE`。
- 标签为层级树,另支持互斥分类(如"项目""状态")。

---

## 8. 相似度

三层分离,均由 analyzer 插件提供:

| 层级     | 方法                  | 解决的问题                     | 成本      |
| -------- | --------------------- | ------------------------------ | --------- |
| 完全重复 | 内容哈希              | 同一文件的副本                 | 极低      |
| 近似重复 | 感知哈希(pHash/dHash) | 同一设计的不同尺寸、格式、压缩 | 低        |
| 语义相似 | 图像嵌入 + 向量索引   | 风格相近、同类素材             | 较高,可选 |

- 结果写入 vectors.db 和 `similarity_groups(group_id, asset_id, layer, distance)`。
- UI 可折叠相似项、仅显示代表图。
- `similar_to` 是查询 AST 的谓词,可与评分、标签等自由组合。

---

## 9. 版本管理(关系与堆叠)

### 9.1 范围决定

- **做:** 资产之间的关系、版本堆叠、"当前版本"标记、自动建议与人工确认。
- **不做:** 文件差异、历史快照、恢复旧内容。若将来需要,作为可选插件(如引用 Git,或硬链接到内容寻址快照目录),不进入核心。

### 9.2 结构

- `asset_relations`:type 取 `version_of`、`derived_from`、`export_of`、`variant_of`;含 confidence、source、status(suggested/confirmed/rejected)。
- `stacks` + `stack_items`:一个堆叠对应一个逻辑作品,`primary_asset` 指向当前版本,`position` 表示顺序。
- 网格中一个堆叠显示为一张,可展开查看所有版本。

### 9.3 自动检测(产生"建议")

信号来源:文件名模式(`_v2`、`_final`、日期后缀)、修改时间顺序、相似度(例如 PSD 与其 PNG 导出)、同目录与命名前缀。每条建议带 confidence 与依据,由用户确认后才变为 confirmed。被拒绝的建议保留 rejected 状态,避免反复提示。

### 9.4 可读性交给 AI

版本"可读性"(这一版改了什么、为什么)不放进核心数据结构,而是由 analyzer 插件生成并存入 `x.<plugin>.*` 命名空间,例如:

- 版本摘要(基于相似度差异、元数据差异、文件名与时间线);
- 堆叠的自动命名与"当前版本"推荐;
- 变更说明草稿,由用户采纳后写入 `user.note`。

核心只保证结构正确(关系、顺序、状态);AI 输出始终标记来源,可被忽略或覆盖。MCP 暴露 `get_stack`、`suggest_relations` 等工具,让 Agent 参与整理。

---

## 10. 界面与工作区

窗口分两层:一行固定顶栏,加一个可任意排列的工作区。没有固定侧栏,资产集列表本身也是一个子窗口。可交互的布局原型见项目内 `prototype/layout.html`。

### 10.1 顶栏(借鉴 Arke)

单行,高 48 px,同时充当标题栏。

| 区域 | 内容                                               |
| ---- | -------------------------------------------------- |
| 左   | 应用图标、后退、前进、刷新索引、工作区预设         |
| 中   | 全局搜索框(Ctrl+F),居中,最宽 480 px                |
| 右   | 任务与历史(有未读时显示圆点)、最小化、最大化、关闭 |

- 全局搜索生成查询 AST 的文本条件,与过滤器叠加,对所有资产网格生效。
- 空白处可拖动窗口;按钮和输入框不放进拖动区域。

### 10.2 工作区(借鉴 Blender)

子窗口铺满工作区,互不重叠。

| 操作                           | 结果                            |
| ------------------------------ | ------------------------------- |
| 拖角点向自身内部               | 分割(横向拖为左右,纵向拖为上下) |
| 拖角点到共享整条边的相邻子窗口 | 合并                            |
| 拖标题栏到另一子窗口边缘       | 停靠到该侧                      |
| 拖标题栏到另一子窗口中央       | 交换内容                        |
| 拖边界                         | 调整大小                        |
| Ctrl+空格                      | 最大化或还原当前子窗口          |

- 子窗口名称即插件下拉框:显示当前插件名,点开切换。
- 子窗口有最小尺寸;最后一个子窗口不可关闭。
- 内置预设:浏览、选片、版本整理;用户改动保存为"我的布局"。切换预设保留当前选中的资产集。

### 10.3 资产集子窗口

原"文件夹"子窗口改为资产集管理(资产集定义见第 6 节)。

- 列出"全部资产"和各资产集,显示名称与数量。
- 选中项高亮,并在名称下方显示 2 行简介,超出部分省略。
- 支持新建、重命名、删除,以及把资产拖到收藏集上添加。删除需二次确认,不删除原文件。智能收藏集与目录集不接受拖入。
- 单击为单选。Ctrl+单击可再选一个,最多两个;第三个不生效,并给出提示。
- "全部资产"不参与多选。
- 选中两个时,资产网格子窗口一分为二,各显示一个资产集;取消其中一个后合并。
- 过滤器与全局搜索同时作用于两个网格;预览和元数据跟随最后点击的资产。

### 10.4 资产网格子窗口

标题栏从左到右:插件下拉框、资产集下拉框、瀑布流/方格切换。

- 资产集下拉框显示当前资产集名称,可输入关键字搜索并切换。
- 默认瀑布流:按原始宽高比等宽多列排列,列数随子窗口宽度变化;可切换为方格。
- 瓦片默认不显示文件名,悬停或选中时在底部叠加显示。
- 所有资产上方是简介区,显示当前资产集的名称、类型、数量和完整简介,可编辑,随内容滚动。
- 实现时缩略图需虚拟滚动,并在解码前从索引取得宽高,避免瀑布流跳动。

### 10.5 子窗口与插件

- 内置视图与第三方插件使用同一套注册方式:manifest 的 `view.render` 能力声明 `id`、`title`、`icon`、最小尺寸、订阅的上下文。
- 视图注册表在首个界面版本提供;第三方视图仍放到 v1,并先只支持声明式内容(键值表、列表、网格、文本)。
- 子窗口之间不直接调用,只通过核心的共享上下文通信:`selection`、`query`、`set`(资产集)。
- 插件缺失或崩溃时,子窗口保留原位,显示占位提示和重启按钮,布局不丢。

### 10.6 布局持久化

```json
{"ver":1,"areas":[{"id":"a1","view":"core.grid","x":0,"y":0,"w":1000,"h":1000,"state":{"set":"<id>","mode":"waterfall"}}]}
```

坐标以工作区的千分比表示。布局属于本机用户设置,不写入 `.assetx.jsonl`。

### 10.7 实现路径

- Tauri 路线:dockview 零依赖,支持序列化和弹出窗口(主包 MIT,企业版另行授权)。它以标签组为基础,角点分割与合并需要自己实现;另一做法是像原型那样自写矩形布局。建议先用一到两天验证 dockview 能否做出角点手感。
- Windows 11:Tauri 设置 `decorations: false` 后会失去贴靠布局浮窗,需要用插件或原生覆盖层补回。
- Arke 采用 AGPL-3.0,只借鉴界面形式,不复用代码。

---

## 11. 插件与协议

### 11.1 传输

JSON-RPC 2.0,通过子进程 stdio,按行分隔 JSON(NDJSON),语义与 MCP 对齐。大数据只传路径,不传字节;路径一律为 UTF-8 绝对路径。

### 11.2 Manifest(plugin.json)示例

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

### 11.3 能力类型

| 能力               | 作用                          | 阶段                  |
| ------------------ | ----------------------------- | --------------------- |
| provider.extract   | 读取元数据                    | v0                    |
| provider.thumbnail | 生成缩略图                    | v0                    |
| analyzer.run       | 哈希、嵌入、标注、版本建议    | v0                    |
| action.run         | 批量转换、重命名、导出        | v1                    |
| view.render        | 子窗口视图注册与展示(见 10.5) | 内置视图 v0;第三方 v1 |

### 11.4 通用方法

`initialize`、`shutdown`(请求);`$/progress`、`$/cancel`、`log`(通知)。

### 11.5 核心对外的 MCP 工具(草案)

`search_assets(query, limit)`、`get_asset(id)`、`tag_assets(ids, add, remove)`、`rate_assets(ids, rating, flag)`、`list_sets()`(含目录集与收藏集及简介)、`get_stack(id)`、`suggest_relations(ids)`、`confirm_relation(from,to,type)`、`export_assets(ids, dest, format)`。

### 11.6 错误与稳定性

| 码     | 含义              | 核心处理            |
| ------ | ----------------- | ------------------- |
| -32001 | 文件不可读/不存在 | 标记 missing,不重试 |
| -32002 | 格式不支持        | 跳过并记录一次      |
| -32003 | 超时              | 终止,最多重试 1 次  |
| -32004 | 权限不足          | 记录并停用该能力    |
| -32005 | 资源不足          | 降并发后重试        |
| -32006 | 取消              | 正常结束            |

**卸载:** 默认保留 `x.<plugin-id>.*` 数据。清理由插件自己提供,在卸载前经用户确认后执行。

约束:每插件一个子进程,崩溃后指数退避重启,连续失败 3 次停用;超时由核心强制;返回值经 JSON Schema 校验;插件不直接写数据库,由核心代写并检查命名空间权限;调用幂等;派生数据以 content_hash + 插件版本为缓存键。

版本规则:`major.minor`;0.x 不保证兼容;1.0 后同 major 内只增可选字段,核心忽略未知字段;握手时取双方共同支持的最高版本。

---

## 12. 原型开发范围

原型要回答一个问题:设计师能否用这套界面直觉地找到自己的资产。本节之外的能力不在原型内实现。

### 12.1 技术约定

- Tauri 2 + React + TypeScript,包管理与脚本使用 bun。
- Rust 核心为独立 crate(`assetx-core`),Tauri command 只做薄封装。
- SQLite(WAL)随应用打包;缩略图用 Rust 图像库生成,接口按 `provider.thumbnail` 的形状设计,便于以后换成插件。
- 界面交互以 `prototype/layout.html` 为参照。

### 12.2 范围

| 做 | 不做 |
| --- | --- |
| 添加根目录、扫描、增量重扫 | 第三方插件宿主 |
| PNG、JPEG、WebP、GIF 缩略图;其他格式显示占位图 | RAW、PSD、视频、3D 预览 |
| 瀑布流与方格、虚拟滚动、大图预览 | 图像编辑 |
| 目录集、手工收藏集、简介编辑、双资产集对比 | 智能收藏集 |
| 评分、旗标、标签、基础元数据 | XMP 读写 |
| 全局搜索与过滤器(查询 AST) | MCP、相似度、版本堆叠 |
| 工作区分割、合并、停靠、布局保存 | 弹出窗口、标签组、子窗口改名 |
| `.assetx.jsonl` 单向导出 | 反向导入与冲突处理 |

### 12.3 开发顺序

| 步骤 | 内容 | 完成标志 |
| --- | --- | --- |
| P1 | 建库、扫描、身份规则 | 移动、改名、原地修改后评分不丢;附自动测试 |
| P2 | 缩略图与瀑布流 | 1 万张测试目录滚动流畅,无明显跳动 |
| P3 | 资产集与简介、双集对比 | 与第 10.3、10.4 节一致 |
| P4 | 评分标签、搜索过滤 | 条件可组合;中文 2 字与多字查询都有结果 |
| P5 | 工作区与布局保存 | 重启后布局和所选资产集恢复 |
| P6 | `.assetx.jsonl` 导出 | 每行通过 Schema 校验;删除数据库前后可人工核对 |

### 12.4 体验目标(初始值,实测后调整)

- 5 万资产库:冷启动到首屏 2 秒内,搜索与过滤结果 200 毫秒内返回。
- 找一张"记得大概样子和项目"的图,不超过 3 次操作。
- 找 3 到 5 位设计师各用自己的资产试用,记录找不到或绕路的场景,作为下一版的输入。

---

## 13. 路线图

| 里程碑 | 内容 | 验收标准 |
| --- | --- | --- |
| M0 规范 | 数据模型、查询 AST、JSON Schema | 本文与 Schema 一致 |
| M1 可用原型 | 第 12 节全部内容 | 12.3 各步完成,12.4 有实测数据 |
| M2 索引与插件 | 插件宿主、exiftool、RAW/PSD 缩略图、完全与近似重复、`.assetx.jsonl` 反向导入 | 5 万张测试库增量重扫仅需数秒;杀掉任一插件核心不卡顿;删除派生数据后可完整重建 |
| M3 Agent | MCP server | Agent 与界面使用同一查询接口 |
| M4 版本与相似 | 关系与堆叠、文件名与相似度建议、AI 摘要、语义相似、可选 XMP | 建议可确认或拒绝 |
| M5 领域扩展 | 3D(Blender/SketchUp 缩略图)、字体、设计稿;按需评估导出分发类插件 | 不改核心即可接入 |

**测试数据集:** 约 5 万张图片,含重命名、移动、原地修改、损坏文件、PNG 文本块、多版本导出、近似重复。

---

## 14. 风险

| 风险                          | 缓解                                                 |
| ----------------------------- | ---------------------------------------------------- |
| 范围蔓延到团队协作与分发类 DAM 功能 | 以 1.5 节为边界;此类需求只考虑插件                   |
| "相当完善"导致原型迟迟不可用 | 原型按第 12 节收敛,先验证定位体验                    |
| 版本管理滑向 VCS              | 白皮书明确边界,快照作为可选插件                      |
| 插件依赖差异大(Blender、CUDA) | 子进程隔离 + manifest 声明运行时                     |
| 许可证污染                    | 对 Arke(AGPL-3.0)、digiKam(GPL)只借鉴思路,不复制代码 |
| 数据迁移不可逆                | 从第一天使用迁移工具;`.assetx.jsonl` 保证可退出     |
| 纯 Rust RAW/格式支持不全      | provider 允许调用 LibRaw、exiftool、FFmpeg           |

---

## 15. 决定与待决问题

### 15.1 已决定

| 问题 | 决定 |
| --- | --- |
| 哈希 | 只用 BLAKE3,全量流式计算 |
| 插件卸载后的数据 | 保留;清理由插件提供 |
| 核心与界面 | Rust + Tauri;暂不考虑 GPUI |
| 名称与许可 | 暂定 assetX;非商用(具体许可证见 15.2) |
| XMP | 默认不写入、不生成 sidecar;开启后的格式规则见 5.4 |
| 简介生成 | 用户与 AI 并存 |
| 收藏集便携 | 编辑完成后写入 `.assetx.jsonl` 的 `set` 记录 |
| 同内容不同名文件 | 以文件名为记录键,哈希用于识别改名 |
| 身份哈希是否去除元数据 | 原型不做,见下 |

**去元数据内容哈希的开销:** 运行时开销主要是再读一遍图像数据,并不算大;真正的成本是每种格式都要正确解析。默认不写文件后,应用自身不再引起哈希变化,外部原地修改由第 6 节规则 5 处理。以后如需要,可由 exiftool 插件提供 `ImageDataHash`(支持 JPEG、TIFF、PNG、部分 RAW、MP4 等,默认 MD5,可选 SHA256),作为辅助匹配信号。

### 15.2 未决定

1. **非商用的含义(发布前必须确认):** 目标用户是职业设计师。若直接采用 PolyForm Noncommercial 1.0.0,只允许非商业目的的使用,设计师用它处理商业项目很可能不在许可范围内。若本意是"允许工作中使用,禁止他人售卖本软件",需要换一种条款。
2. 版本建议的置信度阈值与呈现方式(M4)。
3. `.assetx.jsonl` 大目录分片阈值、命名与压缩触发比例(M2;原型不分片)。
4. 数据库与人工编辑冲突的处理界面(M2;暂定数据库优先并提示)。
5. `ext` 的大小上限(M2)。
6. 点开头文件名在目标平台上的同步与备份行为(原型阶段实测)。

原型暂按以下默认处理:不做标签组;弹出到第二显示器放到 v1;子窗口名称不可自定义。

---

## 16. 参考

- Arke(Koimsurai/Arke):文件管理器,含集成 API 文档。
- digiKam 文档:数据库设置、插件设置、功能列表。
- AfterFrame(YIWANG3/AfterFrame):本地优先照片库,支持 MCP。
- Model Context Protocol、JSON-RPC 2.0、JSON Schema 2020-12。
- [Blender 区域操作](https://docs.blender.org/manual/en/latest/interface/window_system/areas.html)。
- [Dockview](https://github.com/dockview/dockview)。
- [Tauri 无边框窗口的贴靠布局问题](https://github.com/tauri-apps/tauri/issues/4531)。
- [IBM:What is digital asset management](https://www.ibm.com/think/topics/digital-asset-management)。
- [Microsoft:Guide to digital asset management](https://www.microsoft.com/en-us/microsoft-365/content-management-solutions/digital-asset-management)。
- [Adobe:Lightroom Classic 元数据与 XMP](https://helpx.adobe.com/lightroom-classic/desktop/organize-photos-in-lightroom-classic/metadata-basics-actions.html)。
- [ExifTool Extra Tags(ImageDataHash)](https://exiftool.org/TagNames/Extra.html)。
- [SQLite FTS5 trigram 分词器](https://www.sqlite.org/fts5.html#the_trigram_tokenizer)。
- [BLAKE3](https://github.com/BLAKE3-team/BLAKE3)。
- [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0)。
