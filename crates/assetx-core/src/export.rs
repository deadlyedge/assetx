//! Single-direction export to the portable layer `.assetx.jsonl` (whitepaper v0.6,
//! sections 5.2 and 5.6 M1): `core.db` is the only source, each asset set writes
//! one compacted file: a `folder` record first, then one `asset` record per file.

use std::path::{Path, PathBuf};

use rusqlite::params;
use serde_json::json;

use crate::folders;
use crate::query;

pub const SCHEMA_VER: &str = "1.4";

#[derive(Debug)]
pub enum ExportError {
    Db(rusqlite::Error),
    Io(std::io::Error),
    NotFound(String),
}

impl From<rusqlite::Error> for ExportError {
    fn from(e: rusqlite::Error) -> Self {
        ExportError::Db(e)
    }
}

impl From<std::io::Error> for ExportError {
    fn from(e: std::io::Error) -> Self {
        ExportError::Io(e)
    }
}

impl std::fmt::Display for ExportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ExportError::Db(e) => write!(f, "database error: {e}"),
            ExportError::Io(e) => write!(f, "io error: {e}"),
            ExportError::NotFound(p) => write!(f, "folder not found: {p}"),
        }
    }
}

impl std::error::Error for ExportError {}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExportReport {
    pub folders: usize,
    pub assets: usize,
}

struct AssetRow {
    id: String,
    name: String,
    name_path: String,
    hash: String,
    rating: i64,
    flag: String,
    color_label: Option<String>,
    rev: i64,
    updated_at: String,
}

fn file_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

/// Export one asset set to `<folder>/.assetx.jsonl`. Returns the number of records written.
pub fn export_folder(conn: &mut rusqlite::Connection, uuid: &str) -> Result<usize, ExportError> {
    let (path, summary, rev, updated_at): (String, String, i64, String) = conn
        .query_row(
            "SELECT path, COALESCE(summary, ''), rev, updated_at FROM folders WHERE uuid = ?1",
            params![uuid],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|_| ExportError::NotFound(uuid.to_string()))?;
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err(ExportError::NotFound(path));
    }

    let mut lines: Vec<String> = Vec::new();
    let mut folder = json!({
        "t": "folder",
        "schema_ver": SCHEMA_VER,
        "folder_uuid": uuid,
        "rev": rev,
        "updated_at": updated_at,
    });
    if !summary.is_empty() {
        folder["summary"] = json!(summary);
    }
    lines.push(folder.to_string());

    // Asset records: every present location directly inside this folder.
    let mut rows: Vec<AssetRow> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT a.id, l.path, a.content_hash, a.rating, a.flag, a.color_label, a.rev, a.updated_at
             FROM assets a JOIN locations l ON l.asset_id = a.id
             WHERE l.status = 'present'",
        )?;
        let mapped = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, String>(7)?,
            ))
        })?;
        for row in mapped {
            let (id, loc_path, hash, rating, flag, color_label, rev, updated_at) = row?;
            if folders::parent_dir(&loc_path).as_deref() != Some(path.as_str()) {
                continue;
            }
            rows.push(AssetRow {
                id,
                name: file_name(&loc_path),
                name_path: loc_path,
                hash,
                rating,
                flag,
                color_label,
                rev,
                updated_at,
            });
        }
    }
    rows.sort_by(|a, b| a.name.cmp(&b.name));

    for row in &rows {
        let tags = query::tags_of(conn, &row.id)?;
        let mut asset = json!({
            "t": "asset",
            "name": row.name,
            "hash": row.hash,
            "rating": row.rating,
            "flag": row.flag,
            "xmp_state": "none",
            "rev": row.rev,
            "updated_at": row.updated_at,
            "ext": {},
        });
        if !tags.is_empty() {
            asset["tags"] = json!(tags);
        }
        if let Some(label) = &row.color_label {
            asset["color_label"] = json!(label);
        }
        lines.push(asset.to_string());
    }

    // Relation records that touch an asset of this folder.
    let ids: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    if !ids.is_empty() {
        let mut stmt = conn.prepare(
            "SELECT from_asset, to_asset, type, confidence, source, status
             FROM asset_relations",
        )?;
        let mapped = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<f64>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, String>(5)?,
            ))
        })?;
        let mut hash_of = std::collections::HashMap::new();
        for id in &ids {
            if let Ok(hash) = conn.query_row(
                "SELECT content_hash FROM assets WHERE id = ?1",
                params![id],
                |r| r.get::<_, String>(0),
            ) {
                hash_of.insert(id.clone(), hash);
            }
        }
        for row in mapped {
            let (from, to, kind, confidence, source, status) = row?;
            let (Some(fh), Some(th)) = (hash_of.get(&from), hash_of.get(&to)) else {
                continue;
            };
            let mut rel = json!({
                "t": "rel",
                "from": fh,
                "to": th,
                "type": kind,
                "status": status,
                "rev": 0,
            });
            if let Some(c) = confidence {
                rel["confidence"] = json!(c);
            }
            if let Some(s) = source {
                rel["source"] = json!(s);
            }
            lines.push(rel.to_string());
        }
    }

    let mut text = lines.join("\n");
    text.push('\n');
    let dest = dir.join(".assetx.jsonl");
    let tmp = dir.join(".assetx.jsonl.tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, &dest)?;
    Ok(lines.len())
}

/// Export every asset set that still exists on disk.
pub fn export_all(conn: &mut rusqlite::Connection) -> Result<ExportReport, ExportError> {
    let sets = folders::list_sets(conn)?;
    let mut report = ExportReport::default();
    for set in sets {
        export_folder(conn, &set.uuid)?;
        report.folders += 1;
        report.assets += set.asset_count as usize;
    }
    Ok(report)
}
