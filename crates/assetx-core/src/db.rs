//! Database bootstrap for `core.db` (SQLite, WAL).
//!
//! Schema follows the whitepaper v0.6 data model: assets, locations, metadata,
//! tags, asset_tags, asset_relations, stacks, stack_items, jobs, folders, hash_history.

use rusqlite::Connection;
use std::path::{Path, PathBuf};

pub const SCHEMA_VERSION: i64 = 4;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  size INTEGER,
  mime TEXT,
  kind TEXT,
  width INTEGER,
  height INTEGER,
  rating INTEGER NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
  flag TEXT NOT NULL DEFAULT 'none' CHECK(flag IN ('none','pick','reject')),
  color_label TEXT,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_hash ON assets(content_hash);

CREATE TABLE IF NOT EXISTS locations (
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  path TEXT PRIMARY KEY,
  mtime_ns INTEGER NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'present' CHECK(status IN ('present','missing'))
);
CREATE INDEX IF NOT EXISTS idx_locations_asset ON locations(asset_id);

CREATE TABLE IF NOT EXISTS metadata (
  asset_id TEXT NOT NULL,
  ns TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  source TEXT NOT NULL,
  PRIMARY KEY (asset_id, ns, key)
);
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  parent_id TEXT
);
CREATE TABLE IF NOT EXISTS asset_tags (
  asset_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (asset_id, tag_id)
);
CREATE TABLE IF NOT EXISTS asset_relations (
  from_asset TEXT NOT NULL,
  to_asset TEXT NOT NULL,
  type TEXT NOT NULL,
  confidence REAL,
  source TEXT,
  status TEXT NOT NULL DEFAULT 'suggested',
  PRIMARY KEY (from_asset, to_asset, type)
);
CREATE TABLE IF NOT EXISTS stacks (
  id TEXT PRIMARY KEY,
  name TEXT,
  primary_asset TEXT
);
CREATE TABLE IF NOT EXISTS stack_items (
  stack_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (stack_id, asset_id)
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  plugin TEXT,
  method TEXT,
  asset_id TEXT,
  state TEXT NOT NULL,
  progress REAL,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS folders (
  uuid TEXT PRIMARY KEY,
  path TEXT,
  copied_from TEXT,
  summary TEXT,
  summary_ai TEXT,
  rev INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hash_history (
  asset_id TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  new_hash TEXT NOT NULL,
  reason TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS assets_fts USING fts5(
  asset_id UNINDEXED,
  body,
  tokenize = 'trigram'
);
"#;

/// Application data directory: `%LOCALAPPDATA%\assetX` (via `ProjectDirs`).
pub fn data_dir() -> PathBuf {
    directories::ProjectDirs::from("com", "deadlyedge", "assetX")
        .map(|d| d.data_dir().to_path_buf())
        .unwrap_or_else(|| PathBuf::from(".assetx-data"))
}

/// Default location of `core.db` inside the data directory.
pub fn default_db_path() -> PathBuf {
    data_dir().join("core.db")
}

/// Open (creating if needed) the core database and apply the schema.
pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    init(&conn)?;
    Ok(conn)
}

/// Apply the schema to an existing connection (idempotent).
pub fn init(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(SCHEMA)?;
    // v1 -> v2: image dimensions live on assets so the waterfall can lay out
    // before any thumbnail is decoded.
    if !has_column(conn, "assets", "width")? {
        conn.execute_batch("ALTER TABLE assets ADD COLUMN width INTEGER;")?;
    }
    if !has_column(conn, "assets", "height")? {
        conn.execute_batch("ALTER TABLE assets ADD COLUMN height INTEGER;")?;
    }
    // v3 -> v4: record revision, required by asset lines in the portable layer.
    if !has_column(conn, "assets", "rev")? {
        conn.execute_batch("ALTER TABLE assets ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;")?;
    }
    conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    Ok(())
}

fn has_column(conn: &Connection, table: &str, column: &str) -> rusqlite::Result<bool> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        if name == column {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Current UTC time as an RFC 3339 string.
pub fn now_iso() -> String {
    time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_default()
}
