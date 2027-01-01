//! assetX core: local-first asset index.
//!
//! P1 scope: database bootstrap, directory scanning, and the identity rules
//! (see `docs/whitepaper/AssetX 设计师资产管理应用白皮书 v0.6.md`, sections 5 and 6).

pub mod db;
pub mod scan;

pub use scan::{hash_file, list_assets, scan_root, AssetRow, ScanError, ScanReport};
