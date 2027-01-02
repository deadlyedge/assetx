//! Application directories (whitepaper 13).
//!
//! Everything the app keeps lives under one directory: `%APPDATA%\assetX` on
//! Windows (`~/.config/assetX` elsewhere). No organisation segment, no extra
//! `data` nesting: `core.db`, `thumbs/`, `workspace.json` and `logs/` sit side
//! by side.
//!
//! [`migrate_legacy`] copies the old `ProjectDirs` location
//! (`%APPDATA%\deadlyedge\assetX\data`) over once, without deleting it.

use std::fs;
use std::path::{Path, PathBuf};

/// `%APPDATA%\assetX` — the one directory holding all application state.
pub fn app_dir() -> PathBuf {
    if let Ok(base) = std::env::var("APPDATA")
        && !base.is_empty()
    {
        return PathBuf::from(base).join("assetX");
    }
    if let Ok(base) = std::env::var("XDG_CONFIG_HOME")
        && !base.is_empty()
    {
        return PathBuf::from(base).join("assetX");
    }
    directories::BaseDirs::new()
        .map(|d| d.config_dir().join("assetX"))
        .unwrap_or_else(|| PathBuf::from(".assetx"))
}

/// `<app dir>/logs` — one plain-text file per day (see [`crate::logs`]).
pub fn logs_dir() -> PathBuf {
    app_dir().join("logs")
}

/// Copy files from the legacy `ProjectDirs` directory into [`app_dir`].
/// Existing files in the new directory are never overwritten; the old tree is
/// left untouched.
pub fn migrate_legacy() {
    let Some(legacy) = directories::ProjectDirs::from("com", "deadlyedge", "assetX")
        .map(|d| d.data_dir().to_path_buf())
    else {
        return;
    };
    let dest = app_dir();
    if legacy == dest || !legacy.is_dir() {
        return;
    }
    copy_missing(&legacy, &dest);
}

fn copy_missing(src: &Path, dst: &Path) {
    let Ok(entries) = fs::read_dir(src) else {
        return;
    };
    let _ = fs::create_dir_all(dst);
    for entry in entries.flatten() {
        let path = entry.path();
        let target = dst.join(entry.file_name());
        match entry.file_type() {
            Ok(t) if t.is_dir() => copy_missing(&path, &target),
            Ok(t) if t.is_file() => {
                if !target.exists() {
                    let _ = fs::copy(&path, &target);
                }
            }
            _ => {}
        }
    }
}
