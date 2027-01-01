# assetX

Local-first asset organizer and viewer for individual designers.

[中文版](README.zh-CN.md)

Design docs live in [`docs/whitepaper/`](docs/whitepaper/) (currently v0.6, written in Chinese); vocabulary is in [`GLOSSARY.md`](GLOSSARY.md) and settled trade-offs in [`docs/adr/`](docs/adr/).

## Status

- **P1 done**: core database, directory scanning, identity rules (rating survives move, rename and in-place edit).
- **P2 done**: WebP thumbnails generated in parallel, image dimensions in the index, waterfall grid with virtual scrolling.
- **Next**: P3 asset sets and summaries, two-set comparison.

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

- `core.db` and thumbnails (`thumbs/<prefix>/<hash>_400.webp`) live in the app data directory (`%APPDATA%\deadlyedge\assetX` on Windows), overridable with `--db` / `--data`.
- `.assetx.jsonl` (the portable layer) is not written yet; export lands in P6.

## Conventions

UI copy, code and README are English. Design docs (whitepaper, references, glossary, ADRs) stay Chinese. Changing `README.md` means updating `README.zh-CN.md` too.
