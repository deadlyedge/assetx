//! assetX core: local-first asset index.
//!
//! P1: database bootstrap, directory scanning, identity rules.
//! P2: thumbnails, image dimensions, the grid read model.

pub mod db;
pub mod grid;
pub mod scan;
pub mod thumbs;

pub use grid::{list_grid, GridItem};
pub use scan::{hash_file, list_assets, scan_root, scan_root_in, AssetRow, ScanError, ScanReport};
