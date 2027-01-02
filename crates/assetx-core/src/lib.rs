//! assetX core: local-first asset index.
//!
//! P1: database bootstrap, directory scanning, identity rules.
//! P2: thumbnails, image dimensions, the grid read model.
//! P3: asset sets (= folders), summaries, rename, per-set grid.
//! P4: query AST, full-text search, rating / flag / tags, facets.
//! P5: workspace layout persistence.
//! P6: single-direction export to `.assetx.jsonl`.

pub mod db;
pub mod export;
pub mod folders;
pub mod grid;
pub mod logs;
pub mod paths;
pub mod query;
pub mod scan;
pub mod thumbs;
pub mod workspace;

pub use folders::{list_sets, remove_set, rename_set, set_summary, AssetSet, RenameError};
pub use logs::LogEntry;
pub use paths::app_dir;
pub use grid::{list_grid, list_grid_in, GridItem};
pub use query::{facets, search, Facets, QueryError};
pub use scan::{hash_file, list_assets, scan_root, scan_root_in, AssetRow, ScanError, ScanReport};
