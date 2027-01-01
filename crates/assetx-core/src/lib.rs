//! assetX core: local-first asset index.
//!
//! P1: database bootstrap, directory scanning, identity rules.
//! P2: thumbnails, image dimensions, the grid read model.
//! P3: asset sets (= folders), summaries, rename, per-set grid.

pub mod db;
pub mod folders;
pub mod grid;
pub mod scan;
pub mod thumbs;

pub use folders::{list_sets, rename_set, set_summary, AssetSet, RenameError};
pub use grid::{list_grid, list_grid_in, GridItem};
pub use scan::{hash_file, list_assets, scan_root, scan_root_in, AssetRow, ScanError, ScanReport};
