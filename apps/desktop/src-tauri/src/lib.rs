//! Thin Tauri shell over `assetx-core`: commands stay one-liners, all logic lives in the crate.

use std::path::Path;

use assetx_core::{db, scan_root, ScanReport};
use serde::Serialize;

#[derive(Serialize)]
struct ScanSummary {
    files_seen: usize,
    unchanged: usize,
    added: usize,
    moved: usize,
    copied: usize,
    edited: usize,
    missing: usize,
}

impl From<ScanReport> for ScanSummary {
    fn from(r: ScanReport) -> Self {
        ScanSummary {
            files_seen: r.files_seen,
            unchanged: r.unchanged,
            added: r.added,
            moved: r.moved,
            copied: r.copied,
            edited: r.edited,
            missing: r.missing,
        }
    }
}

/// Scan an asset root into the default `core.db`.
#[tauri::command]
fn scan_library(root: String) -> Result<ScanSummary, String> {
    let mut conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    let report = scan_root(&mut conn, Path::new(&root)).map_err(|e| e.to_string())?;
    Ok(report.into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![scan_library])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
