//! Asset sets are folders (whitepaper v0.6, sections 6 and 10.3).
//!
//! A folder row exists for every directory that directly holds indexed files.
//! Its name is the directory name (no separate name field), its summary lives in
//! `folders.summary`, and renaming a set renames the directory on disk.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};

use crate::db;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetSet {
    pub uuid: String,
    pub name: String,
    pub path: String,
    pub summary: String,
    pub asset_count: i64,
}

#[derive(Debug)]
pub enum RenameError {
    NotFound,
    Invalid(String),
    Exists(String),
    Io(std::io::Error),
    Db(rusqlite::Error),
}

impl From<std::io::Error> for RenameError {
    fn from(e: std::io::Error) -> Self {
        RenameError::Io(e)
    }
}

impl From<rusqlite::Error> for RenameError {
    fn from(e: rusqlite::Error) -> Self {
        RenameError::Db(e)
    }
}

impl std::fmt::Display for RenameError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RenameError::NotFound => write!(f, "asset set not found"),
            RenameError::Invalid(m) => write!(f, "invalid name: {m}"),
            RenameError::Exists(p) => write!(f, "target already exists: {p}"),
            RenameError::Io(e) => write!(f, "io error: {e}"),
            RenameError::Db(e) => write!(f, "database error: {e}"),
        }
    }
}

impl std::error::Error for RenameError {}

/// Last path segment, i.e. the asset set name.
pub fn name_of_dir(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

/// Direct parent directory of a location path.
pub fn parent_dir(path: &str) -> Option<String> {
    Path::new(path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
}

/// Number of present locations per directory (direct children only).
fn dir_counts(conn: &Connection) -> rusqlite::Result<HashMap<String, i64>> {
    let mut counts = HashMap::new();
    let mut stmt = conn.prepare("SELECT path FROM locations WHERE status = 'present'")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    for row in rows {
        if let Some(dir) = parent_dir(&row?) {
            *counts.entry(dir).or_insert(0) += 1;
        }
    }
    Ok(counts)
}

/// Register a folder row for every directory that holds files; drop rows whose
/// directory is gone. Called at the end of every scan.
pub fn sync_folders(conn: &Connection, now: &str) -> rusqlite::Result<()> {
    let counts = dir_counts(conn)?;

    let mut existing: Vec<(String, String)> = Vec::new();
    {
        let mut stmt = conn.prepare("SELECT uuid, path FROM folders")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            existing.push(row?);
        }
    }

    for dir in counts.keys() {
        if existing.iter().any(|(_, path)| path == dir) {
            continue;
        }
        let uuid = ulid::Ulid::generate().to_string();
        conn.execute(
            "INSERT INTO folders(uuid, path, summary, rev, updated_at) VALUES (?1, ?2, '', 0, ?3)",
            params![uuid, dir, now],
        )?;
    }

    for (uuid, path) in &existing {
        if !Path::new(path).is_dir() {
            conn.execute("DELETE FROM folders WHERE uuid = ?1", params![uuid])?;
        }
    }
    Ok(())
}

/// All asset sets that still exist on disk, ordered by name.
pub fn list_sets(conn: &Connection) -> rusqlite::Result<Vec<AssetSet>> {
    let counts = dir_counts(conn)?;

    let mut folders: Vec<(String, String, String)> = Vec::new();
    {
        let mut stmt = conn.prepare("SELECT uuid, path, COALESCE(summary, '') FROM folders")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get(1)?, r.get(2)?)))?;
        for row in rows {
            folders.push(row?);
        }
    }

    let mut sets: Vec<AssetSet> = Vec::new();
    for (uuid, path, summary) in folders {
        if !Path::new(&path).is_dir() {
            continue;
        }
        sets.push(AssetSet {
            name: name_of_dir(&path),
            asset_count: counts.get(&path).copied().unwrap_or(0),
            uuid,
            path,
            summary,
        });
    }
    sets.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.path.cmp(&b.path))
    });
    Ok(sets)
}

/// Edit an asset set's summary; bumps `rev`.
pub fn set_summary(conn: &Connection, uuid: &str, summary: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE folders SET summary = ?1, rev = rev + 1, updated_at = ?2 WHERE uuid = ?3",
        params![summary, db::now_iso(), uuid],
    )?;
    Ok(())
}

/// Remove an asset set from the library: drop the folder row and every asset
/// whose only location is inside that directory. Files on disk stay untouched.
/// Returns false when the uuid is unknown.
pub fn remove_set(conn: &mut Connection, uuid: &str) -> rusqlite::Result<bool> {
    let dir: Option<String> = conn
        .query_row("SELECT path FROM folders WHERE uuid = ?1", params![uuid], |r| {
            r.get(0)
        })
        .optional()?;
    let Some(dir) = dir else {
        return Ok(false);
    };
    let prefix = format!("{dir}{}", std::path::MAIN_SEPARATOR);
    let escaped = prefix
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let like = format!("{escaped}%");

    let tx = conn.transaction()?;
    let touched: Vec<String> = {
        let mut stmt = tx.prepare(
            "SELECT DISTINCT asset_id FROM locations WHERE path LIKE ?1 ESCAPE '\\'",
        )?;
        let rows = stmt.query_map(params![like], |r| r.get::<_, String>(0))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    tx.execute(
        "DELETE FROM locations WHERE path LIKE ?1 ESCAPE '\\'",
        params![like],
    )?;
    for id in touched {
        let left: i64 = tx.query_row(
            "SELECT COUNT(*) FROM locations WHERE asset_id = ?1",
            params![id],
            |r| r.get(0),
        )?;
        if left > 0 {
            continue;
        }
        tx.execute("DELETE FROM assets WHERE id = ?1", params![id])?;
        tx.execute("DELETE FROM metadata WHERE asset_id = ?1", params![id])?;
        tx.execute("DELETE FROM asset_tags WHERE asset_id = ?1", params![id])?;
        tx.execute("DELETE FROM stack_items WHERE asset_id = ?1", params![id])?;
        tx.execute(
            "DELETE FROM asset_relations WHERE from_asset = ?1 OR to_asset = ?1",
            params![id],
        )?;
        tx.execute("DELETE FROM hash_history WHERE asset_id = ?1", params![id])?;
    }
    tx.execute("DELETE FROM folders WHERE uuid = ?1", params![uuid])?;
    tx.execute(
        "DELETE FROM folders WHERE path LIKE ?1 ESCAPE '\\'",
        params![like],
    )?;
    tx.commit()?;
    crate::query::rebuild_fts(conn)?;
    Ok(true)
}

fn rewrite_prefix(old_dir: &str, new_dir: &str, path: &str) -> Option<String> {
    if path == old_dir {
        return Some(new_dir.to_string());
    }
    let sep = std::path::MAIN_SEPARATOR;
    let prefix = format!("{old_dir}{sep}");
    path.strip_prefix(&prefix)
        .map(|rest| format!("{new_dir}{sep}{rest}"))
}

/// Rename an asset set: rename the directory on disk, then rewrite every stored
/// path (folder rows, including nested ones, and locations). File contents and
/// asset identities are untouched.
pub fn rename_set(conn: &mut Connection, uuid: &str, new_name: &str) -> Result<String, RenameError> {
    let new_name = new_name.trim();
    if new_name.is_empty()
        || new_name == "."
        || new_name == ".."
        || new_name.contains(['/', '\\'])
    {
        return Err(RenameError::Invalid(
            "name must be a single path segment".to_string(),
        ));
    }

    let old_path: String = conn
        .query_row(
            "SELECT path FROM folders WHERE uuid = ?1",
            params![uuid],
            |r| r.get(0),
        )
        .map_err(|_| RenameError::NotFound)?;

    let old = PathBuf::from(&old_path);
    let parent = old
        .parent()
        .ok_or_else(|| RenameError::Invalid("folder has no parent".to_string()))?
        .to_path_buf();
    let new_path = parent.join(new_name);
    if new_path.exists() {
        return Err(RenameError::Exists(new_path.to_string_lossy().into_owned()));
    }

    std::fs::rename(&old, &new_path)?;

    let new_path_string = new_path.to_string_lossy().into_owned();
    let now = db::now_iso();
    let tx = conn.transaction()?;

    let mut folder_updates: Vec<(String, String)> = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT uuid, path FROM folders")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (id, path) = row?;
            if let Some(next) = rewrite_prefix(&old_path, &new_path_string, &path) {
                folder_updates.push((id, next));
            }
        }
    }
    for (id, next) in folder_updates {
        let bump = i64::from(id == uuid);
        tx.execute(
            "UPDATE folders SET path = ?1, rev = rev + ?2, updated_at = ?3 WHERE uuid = ?4",
            params![next, bump, now, id],
        )?;
    }

    let mut location_updates: Vec<(String, String)> = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT path FROM locations")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for row in rows {
            let path = row?;
            if let Some(next) = rewrite_prefix(&old_path, &new_path_string, &path) {
                location_updates.push((path, next));
            }
        }
    }
    for (from, to) in location_updates {
        tx.execute(
            "UPDATE locations SET path = ?1 WHERE path = ?2",
            params![to, from],
        )?;
    }

    tx.commit()?;
    Ok(new_path_string)
}
