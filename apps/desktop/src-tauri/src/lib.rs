//! Thin Tauri shell over `assetx-core`: commands stay one-liners, all logic lives in the crate.

use std::path::Path;

use assetx_core::workspace::{self, Workspace};
use assetx_core::{db, folders, list_grid_in, query, scan_root, GridItem, ScanReport};
use serde::Serialize;
use tauri::http::Response;

#[derive(Serialize)]
struct ScanSummary {
    files_seen: usize,
    unchanged: usize,
    added: usize,
    moved: usize,
    copied: usize,
    edited: usize,
    missing: usize,
    thumbs_generated: usize,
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
            thumbs_generated: r.thumbs_generated,
        }
    }
}

#[derive(Serialize)]
struct GridItemDto {
    id: String,
    hash: String,
    kind: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
    path: String,
    /// Thumbnail URL served by the `assetx` protocol; `None` means placeholder.
    thumb: Option<String>,
    rating: i64,
    flag: String,
}

impl From<GridItem> for GridItemDto {
    fn from(g: GridItem) -> Self {
        let hex = g
            .content_hash
            .strip_prefix("blake3:")
            .unwrap_or(&g.content_hash)
            .to_string();
        let thumb = if g.kind.as_deref() == Some("image") && g.width.is_some() {
            // Custom schemes are served as http://<scheme>.localhost on Windows.
            Some(format!(
                "http://assetx.localhost/thumb/{hex}/{}",
                assetx_core::thumbs::THUMB_SIZE
            ))
        } else {
            None
        };
        GridItemDto {
            id: g.id,
            hash: g.content_hash,
            kind: g.kind,
            width: g.width,
            height: g.height,
            path: g.path,
            thumb,
            rating: g.rating,
            flag: g.flag,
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

/// All live locations (optionally of one asset set) with the dimensions the waterfall needs.
#[tauri::command]
fn list_grid_items(set: Option<String>) -> Result<Vec<GridItemDto>, String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    let items = list_grid_in(&conn, set.as_deref()).map_err(|e| e.to_string())?;
    Ok(items.into_iter().map(GridItemDto::from).collect())
}

#[derive(Serialize)]
struct SetDto {
    uuid: String,
    name: String,
    path: String,
    summary: String,
    count: i64,
}

/// Query AST search (plus optional asset-set filter).
#[tauri::command]
fn search_assets(
    query: Option<serde_json::Value>,
    set: Option<String>,
) -> Result<Vec<GridItemDto>, String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    let items = assetx_core::search(&conn, query.as_ref(), set.as_deref())
        .map_err(|e| e.to_string())?;
    Ok(items.into_iter().map(GridItemDto::from).collect())
}

#[tauri::command]
fn rate_assets(ids: Vec<String>, rating: i64) -> Result<(), String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    query::set_rating(&conn, &ids, rating).map_err(|e| e.to_string())
}

#[tauri::command]
fn flag_assets(ids: Vec<String>, flag: String) -> Result<(), String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    query::set_flag(&conn, &ids, &flag).map_err(|e| e.to_string())
}

#[tauri::command]
fn tag_assets_add(ids: Vec<String>, tag: String) -> Result<(), String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    query::add_tag(&conn, &ids, &tag).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct TagDto {
    name: String,
    count: i64,
}

#[tauri::command]
fn list_tags() -> Result<Vec<TagDto>, String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    let tags = query::list_tags(&conn).map_err(|e| e.to_string())?;
    Ok(tags
        .into_iter()
        .map(|(name, count)| TagDto { name, count })
        .collect())
}

impl From<folders::AssetSet> for SetDto {
    fn from(s: folders::AssetSet) -> Self {
        SetDto {
            uuid: s.uuid,
            name: s.name,
            path: s.path,
            summary: s.summary,
            count: s.asset_count,
        }
    }
}

/// Asset sets (= folders) that still exist on disk.
#[tauri::command]
fn list_sets() -> Result<Vec<SetDto>, String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    let sets = folders::list_sets(&conn).map_err(|e| e.to_string())?;
    Ok(sets.into_iter().map(SetDto::from).collect())
}

/// Edit an asset set's summary.
#[tauri::command]
fn edit_summary(uuid: String, summary: String) -> Result<(), String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    folders::set_summary(&conn, &uuid, &summary).map_err(|e| e.to_string())
}

/// Rename an asset set: renames the directory on disk and rewrites stored paths.
#[tauri::command]
fn rename_set(uuid: String, name: String) -> Result<String, String> {
    let mut conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    folders::rename_set(&mut conn, &uuid, &name).map_err(|e| e.to_string())
}

/// Remove an asset set from the library; files on disk are left alone.
#[tauri::command]
fn remove_set(uuid: String) -> Result<(), String> {
    let mut conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    folders::remove_set(&mut conn, &uuid)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Append one line to today's activity log file; returns the `HH:MM:SS` stamp.
#[tauri::command]
fn append_log(text: String) -> Result<String, String> {
    assetx_core::logs::append(&text).map_err(|e| e.to_string())
}

/// The most recent activity log lines (oldest first) across the daily files.
#[tauri::command]
fn read_logs(limit: u32) -> Result<Vec<assetx_core::LogEntry>, String> {
    assetx_core::logs::read_recent(limit as usize).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct ExportDto {
    folders: usize,
    assets: usize,
}

/// Export every asset set to its folder's `.assetx.jsonl` (one-direction, P6).
#[tauri::command]
fn export_library() -> Result<ExportDto, String> {
    let mut conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    let report = assetx_core::export::export_all(&mut conn).map_err(|e| e.to_string())?;
    Ok(ExportDto {
        folders: report.folders,
        assets: report.assets,
    })
}

/// Built-in workspace presets (browse / cull / ver).
#[tauri::command]
fn preset_workspace(name: String) -> Workspace {
    workspace::preset(&name)
}

/// Saved workspace layout (local settings, see whitepaper 10.6).
#[tauri::command]
fn load_workspace() -> Workspace {
    workspace::load(&db::data_dir())
}

#[tauri::command]
fn save_workspace(workspace: Workspace) -> Result<(), String> {
    workspace::save(&db::data_dir(), &workspace).map_err(|e| e.to_string())
}

fn thumb_response(hex: &str, size: u32) -> Response<Vec<u8>> {
    let hash = format!("blake3:{hex}");
    let file = assetx_core::thumbs::thumb_path(&db::data_dir(), &hash, size);
    match std::fs::read(&file) {
        Ok(bytes) => Response::builder()
            .header("Content-Type", "image/webp")
            .body(bytes)
            .expect("response"),
        Err(_) => Response::builder()
            .status(404)
            .body(Vec::new())
            .expect("response"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Copy any state left in the legacy `%APPDATA%\deadlyedge\assetX\data` tree.
    assetx_core::paths::migrate_legacy();
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("assetx", |_ctx, request| {
            if let Some(rest) = request.uri().path().strip_prefix("/thumb/") {
                let mut parts = rest.split('/');
                let hex = parts.next().unwrap_or_default();
                let size = parts
                    .next()
                    .and_then(|s| s.parse::<u32>().ok())
                    .unwrap_or(assetx_core::thumbs::THUMB_SIZE);
                if !hex.is_empty() {
                    return thumb_response(hex, size);
                }
            }
            Response::builder()
                .status(404)
                .body(Vec::new())
                .expect("response")
        })
        .invoke_handler(tauri::generate_handler![
            scan_library,
            list_grid_items,
            search_assets,
            list_sets,
            edit_summary,
            rename_set,
            remove_set,
            append_log,
            read_logs,
            rate_assets,
            flag_assets,
            tag_assets_add,
            list_tags,
            load_workspace,
            save_workspace,
            preset_workspace,
            export_library
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
