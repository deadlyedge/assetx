# assetX

Local-first asset organizer and viewer for individual designers.

[中文版](README.zh-CN.md)

Design docs live in [`docs/whitepaper/`](docs/whitepaper/) (currently v0.6, written in Chinese); vocabulary is in [`GLOSSARY.md`](GLOSSARY.md) and settled trade-offs in [`docs/adr/`](docs/adr/).

## Status

- **P1 done**: core database, directory scanning, identity rules (rating survives move, rename and in-place edit).
- **P2 done**: WebP thumbnails generated in parallel, image dimensions in the index, waterfall grid with virtual scrolling.
- **P3 done**: asset sets are folders — registration, summaries, rename (renames the directory), two-set compare.
- **P4 done**: query AST filters, full-text search (trigram FTS5, LIKE fallback under three characters), ratings, flags, tags, facet counts.
- **P5 done**: workspace layout — per-mille rectangle areas, edge resize, corner drag to split or merge, header drag to dock (edge) or swap (centre), maximize (Ctrl+Space), close, Browse/Cull presets, layout and selected sets restored on restart.
- **P6 done**: one-direction export to `.assetx.jsonl` — one compacted file per asset set (`folder` record first, then `asset` records), `rev` tracked on assets, atomic write; CLI `export` and an Export button in the app.
- **Next**: wall-to-wall visuals and the P5 interaction copy from the layout prototype.

## Design ideas

What assetX believes, in the terms the whitepaper uses (see [`GLOSSARY.md`](GLOSSARY.md) for the vocabulary):

- **Files first.** Original files are never modified by default: no XMP writes, no sidecars. Everything assetX derives (thumbnails, vectors, path words) can be thrown away and rebuilt. Writing into files is opt-in per format.
- **Identity comes from content, location is just an attribute.** An asset is `blake3:<64 hex>`; moving, renaming or copying a file never loses its rating, tags or notes. The identity rules are five lines long and covered by tests.
- **An asset set is a folder.** One concept, one place for a name, one filesystem home — no separate "collections" or virtual folders. Its name is the directory name; renaming a set renames the directory. Cross-folder grouping belongs to tags.
- **Names are searchable vocabulary.** Directory and file names become *path words*: derived, indexed, filterable like tags, never merged into user tags. Meaningful names pay off without tagging anything.
- **Two layers of storage.** `core.db` (SQLite, WAL) is the only authority at runtime; a per-folder `.assetx.jsonl` is the portable layer for diffing, migration and agents, written append-only with tombstones and compaction. Everything can be re-imported from it later.
- **One query AST for every surface.** UI filters, saved local queries, MCP and plugins all speak the same JSON query tree, compiled to SQL in the core.
- **Suggest, never silently change.** Detected versions and duplicates arrive as suggestions that a human confirms.
- **Plugins are processes.** JSON-RPC over stdio, one subprocess per plugin, crash-isolated, manifest-declared capabilities and namespaces. The core carries no domain logic; RAW, PSD, 3D, fonts, ML all come in as plugins.
- **A tool for one designer, not a DAM.** Collaboration, approvals and distribution are out of scope; that is what the boundary in the whitepaper is for.

Roadmap in one line: **P1** index and identity rules → **P2** thumbnails and waterfall grid → **P3** asset sets and summaries → **P4** rating, tags, search → **P5** workspace layout → **P6** `.assetx.jsonl` export; then plugins, MCP, similarity, version stacks (M2–M5 in the whitepaper).

## Layout

| Path | What |
| --- | --- |
| `crates/assetx-core` | Core library: SQLite model, scanner, identity rules, thumbnails. No Tauri dependency. |
| `apps/desktop` | Tauri 2 + React + TypeScript shell, bun for packages, biome for lint/format. |
| `docs/` | Whitepaper, references, ADRs, agent docs. |

## Requirements

Rust 1.100+, bun 1.4+, Node 26+ (tooling only). On Windows 11 the webview runtime ships with the OS.

## Commands

```sh
# core acceptance tests (P1 + P2)
cargo test -p assetx-core

# drive the core from the CLI (use --release: image and libwebp are ~200x slower in debug)
cargo run --release -p assetx-core -- --db <db path> --data <data dir> scan <dir>
cargo run --release -p assetx-core -- --db <db path> ls

# generate test images for benchmarks
cargo run --release -p assetx-core --example gen_images -- <dir> <count>

# desktop app
cd apps/desktop && bun install && bun run tauri dev

# lint + format the TypeScript (biome config in apps/desktop/biome.json)
cd apps/desktop && bunx biome check --write src

# production build of the webview
cd apps/desktop && bun run build
```

## Where data lives

- Everything lives under the app directory `%APPDATA%\assetX` on Windows: `core.db`, thumbnails (`thumbs/<prefix>/<hash>_400.webp`), `workspace.json` (layout) and `logs/YYYY-MM-DD.log` (activity log, one file per day). `--db` / `--data` override the database / thumbnail directory.
- `.assetx.jsonl` (the portable layer) is written automatically: after every library change the folders are rescanned and `.assetx.jsonl` is rewritten.
- Activity **logs** are plain text on disk; background **jobs** are a separate concept (the `jobs` table in `core.db`, not wired yet).

## Conventions

UI copy, code and README are English. Design docs (whitepaper, references, glossary, ADRs) stay Chinese. Changing `README.md` means updating `README.zh-CN.md` too.
