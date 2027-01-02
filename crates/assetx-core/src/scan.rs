//! Directory scanning and the identity rules (whitepaper v0.6, section 6).
//!
//! Identity rules, in order:
//! 1. same size + mtime_ns -> skip;
//! 2. otherwise hash the file (blake3);
//! 3. same hash at a new path, old path gone -> move (reuse the missing location);
//! 4. same hash at a new path, old path still there -> copy (second location);
//! 5. same path, hash changed -> same asset, record `hash_history`, keep rating/tags;
//!    if the asset has other copies, split into a new asset and copy the metadata.

use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::{params, Connection, OptionalExtension};
use rayon::prelude::*;

use crate::db;
use crate::folders;
use crate::thumbs;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct ScanReport {
    pub files_seen: usize,
    pub unchanged: usize,
    pub added: usize,
    pub moved: usize,
    pub copied: usize,
    pub edited: usize,
    pub missing: usize,
    pub thumbs_generated: usize,
}

#[derive(Debug)]
pub enum ScanError {
    Io(std::io::Error),
    Db(rusqlite::Error),
}

impl From<std::io::Error> for ScanError {
    fn from(e: std::io::Error) -> Self {
        ScanError::Io(e)
    }
}

impl From<rusqlite::Error> for ScanError {
    fn from(e: rusqlite::Error) -> Self {
        ScanError::Db(e)
    }
}

impl std::fmt::Display for ScanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ScanError::Io(e) => write!(f, "io error: {e}"),
            ScanError::Db(e) => write!(f, "database error: {e}"),
        }
    }
}

impl std::error::Error for ScanError {}

struct FileEntry {
    path: String,
    mtime_ns: i64,
    size: i64,
}

struct LocRow {
    asset_id: String,
    mtime_ns: i64,
    size: i64,
    status: String,
}

/// Content hash of a file: `blake3:<64 hex>`.
pub fn hash_file(path: &Path) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("blake3:{}", hasher.finalize().to_hex()))
}

fn mtime_ns(md: &fs::Metadata) -> i64 {
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos() as i64)
        .unwrap_or(0)
}

fn path_key(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// Drop the Windows verbatim prefix (`\\?\C:\...` -> `C:\...`) so stored paths
/// read naturally in the UI and in exported `.assetx.jsonl`.
fn strip_verbatim(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\")
        && rest.len() >= 3
        && rest.as_bytes()[1] == b':'
    {
        return PathBuf::from(rest.to_string());
    }
    path
}

fn kind_of(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "tif" | "tiff" | "psd" | "arw" | "cr2"
        | "nef" | "dng" | "heic" => "image",
        "blend" | "fbx" | "obj" | "skp" | "3ds" | "exr" => "model3d",
        "otf" | "ttf" | "woff" | "woff2" => "font",
        "mp4" | "mov" | "avi" | "mkv" => "video",
        "wav" | "mp3" | "flac" | "aac" => "audio",
        "txt" | "md" | "pdf" | "doc" | "docx" | "ai" | "svg" | "json" => "doc",
        _ => "other",
    }
}

fn walk(root: &Path, out: &mut Vec<FileEntry>) -> std::io::Result<()> {
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let ft = entry.file_type()?;
            if ft.is_dir() {
                if entry.file_name() == ".assetx.d" {
                    continue;
                }
                stack.push(path);
            } else if ft.is_file() {
                if entry.file_name() == ".assetx.jsonl" {
                    continue;
                }
                let md = entry.metadata()?;
                out.push(FileEntry {
                    path: path_key(&path),
                    mtime_ns: mtime_ns(&md),
                    size: md.len() as i64,
                });
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(())
}

fn copy_asset_metadata(
    tx: &rusqlite::Transaction<'_>,
    from: &str,
    to: &str,
    hash: &str,
    size: i64,
    now: &str,
) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO assets(id, content_hash, size, mime, kind, rating, flag, color_label, created_at, updated_at)
         SELECT ?1, ?2, ?3, mime, kind, rating, flag, color_label, ?4, ?4 FROM assets WHERE id = ?5",
        params![to, hash, size, now, from],
    )?;
    tx.execute(
        "INSERT INTO asset_tags(asset_id, tag_id) SELECT ?1, tag_id FROM asset_tags WHERE asset_id = ?2",
        params![to, from],
    )?;
    tx.execute(
        "INSERT INTO metadata(asset_id, ns, key, value, source)
         SELECT ?1, ns, key, value, source FROM metadata WHERE asset_id = ?2",
        params![to, from],
    )?;
    Ok(())
}

/// Scan `root` recursively and apply the identity rules to the database.
///
/// Serial implementation on purpose: P1 is about correctness of the identity
/// rules, concurrency arrives later behind this same entry point.
pub fn scan_root(conn: &mut Connection, root: &Path) -> Result<ScanReport, ScanError> {
    scan_root_in(conn, root, &db::data_dir())
}

/// Same as [`scan_root`], with the data directory (thumbnails) passed explicitly.
pub fn scan_root_in(
    conn: &mut Connection,
    root: &Path,
    data_dir: &Path,
) -> Result<ScanReport, ScanError> {
    let root = strip_verbatim(root.canonicalize()?);
    let mut entries = Vec::new();
    walk(&root, &mut entries)?;

    let mut report = ScanReport {
        files_seen: entries.len(),
        ..Default::default()
    };
    let walked: HashMap<&str, &FileEntry> = entries.iter().map(|e| (e.path.as_str(), e)).collect();

    let tx = conn.transaction()?;

    // Pass A: load existing locations.
    let mut existing: HashMap<String, LocRow> = HashMap::new();
    {
        let mut stmt = tx.prepare("SELECT path, asset_id, mtime_ns, size, status FROM locations")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        for row in rows {
            let (path, asset_id, mtime_ns, size, status) = row?;
            existing.insert(
                path.clone(),
                LocRow {
                    asset_id,
                    mtime_ns,
                    size,
                    status,
                },
            );
        }
    }

    // Pass B: mark disappeared files as missing and remember them as holes
    // (a hole is where a moved file can land, rule 3).
    // Only locations inside the scanned root are ours to judge: scanning one
    // folder (e.g. "add folder") must not mark the rest of the library missing.
    let root_key = path_key(&root);
    let root_prefix = format!("{root_key}{}", std::path::MAIN_SEPARATOR);
    let mut holes: HashMap<String, Vec<String>> = HashMap::new();
    let mut newly_missing: Vec<String> = Vec::new();
    for (path, loc) in &existing {
        if path != &root_key && !path.starts_with(&root_prefix) {
            continue;
        }
        if !walked.contains_key(path.as_str()) {
            if loc.status != "missing" {
                tx.execute(
                    "UPDATE locations SET status = 'missing' WHERE path = ?1",
                    params![path],
                )?;
                newly_missing.push(path.clone());
            }
            holes.entry(loc.asset_id.clone()).or_default().push(path.clone());
        }
    }
    for v in holes.values_mut() {
        v.sort();
    }

    let now = db::now_iso();

    // Pass C: process what is on disk now.
    for e in &entries {
        match existing.get(&e.path) {
            Some(loc) => {
                if loc.status == "present" && loc.mtime_ns == e.mtime_ns && loc.size == e.size {
                    report.unchanged += 1;
                    continue;
                }

                let hash = hash_file(Path::new(&e.path))?;
                let asset_hash: String = tx.query_row(
                    "SELECT content_hash FROM assets WHERE id = ?1",
                    params![loc.asset_id],
                    |r| r.get(0),
                )?;

                if hash == asset_hash {
                    tx.execute(
                        "UPDATE locations SET mtime_ns = ?1, size = ?2, status = 'present' WHERE path = ?3",
                        params![e.mtime_ns, e.size, e.path],
                    )?;
                    report.unchanged += 1;
                    continue;
                }

                let copies: i64 = tx.query_row(
                    "SELECT COUNT(*) FROM locations WHERE asset_id = ?1 AND path <> ?2",
                    params![loc.asset_id, e.path],
                    |r| r.get(0),
                )?;

                if copies > 0 {
                    // Rule 5, with other copies around: split into a new asset,
                    // carrying the metadata over.
                    let new_id = ulid::Ulid::generate().to_string();
                    copy_asset_metadata(&tx, &loc.asset_id, &new_id, &hash, e.size, &now)?;
                    tx.execute(
                        "INSERT INTO hash_history(asset_id, prev_hash, new_hash, reason, at)
                         VALUES (?1, ?2, ?3, 'edited', ?4)",
                        params![new_id, asset_hash, hash, now],
                    )?;
                    tx.execute(
                        "UPDATE locations SET asset_id = ?1, mtime_ns = ?2, size = ?3, status = 'present' WHERE path = ?4",
                        params![new_id, e.mtime_ns, e.size, e.path],
                    )?;
                } else {
                    tx.execute(
                        "UPDATE assets SET content_hash = ?1, size = ?2, updated_at = ?3 WHERE id = ?4",
                        params![hash, e.size, now, loc.asset_id],
                    )?;
                    tx.execute(
                        "INSERT INTO hash_history(asset_id, prev_hash, new_hash, reason, at)
                         VALUES (?1, ?2, ?3, 'edited', ?4)",
                        params![loc.asset_id, asset_hash, hash, now],
                    )?;
                    tx.execute(
                        "UPDATE locations SET mtime_ns = ?1, size = ?2, status = 'present' WHERE path = ?3",
                        params![e.mtime_ns, e.size, e.path],
                    )?;
                }
                report.edited += 1;
            }
            None => {
                let hash = hash_file(Path::new(&e.path))?;
                let found: Option<String> = tx
                    .query_row(
                        "SELECT id FROM assets WHERE content_hash = ?1 LIMIT 1",
                        params![hash],
                        |r| r.get(0),
                    )
                    .optional()?;

                match found {
                    Some(asset_id) => {
                        let hole = holes
                            .get_mut(&asset_id)
                            .and_then(|v| if v.is_empty() { None } else { Some(v.remove(0)) });
                        match hole {
                            Some(old_path) => {
                                tx.execute(
                                    "UPDATE locations SET path = ?1, mtime_ns = ?2, size = ?3, status = 'present' WHERE path = ?4",
                                    params![e.path, e.mtime_ns, e.size, old_path],
                                )?;
                                if let Some(pos) = newly_missing.iter().position(|p| p == &old_path) {
                                    newly_missing.remove(pos);
                                }
                                report.moved += 1;
                            }
                            None => {
                                tx.execute(
                                    "INSERT INTO locations(asset_id, path, mtime_ns, size, status)
                                     VALUES (?1, ?2, ?3, ?4, 'present')",
                                    params![asset_id, e.path, e.mtime_ns, e.size],
                                )?;
                                report.copied += 1;
                            }
                        }
                    }
                    None => {
                        let id = ulid::Ulid::generate().to_string();
                        tx.execute(
                            "INSERT INTO assets(id, content_hash, size, kind, rating, flag, created_at, updated_at)
                             VALUES (?1, ?2, ?3, ?4, 0, 'none', ?5, ?5)",
                            params![id, hash, e.size, kind_of(Path::new(&e.path)), now],
                        )?;
                        tx.execute(
                            "INSERT INTO locations(asset_id, path, mtime_ns, size, status)
                             VALUES (?1, ?2, ?3, ?4, 'present')",
                            params![id, e.path, e.mtime_ns, e.size],
                        )?;
                        report.added += 1;
                    }
                }
            }
        }
    }

    tx.commit()?;
    report.missing = newly_missing.len();

    // Thumbs pass: image assets need dimensions plus a thumbnail. The waterfall
    // reads the dimensions from the index, so they must exist before the UI asks.
    let mut image_assets: Vec<(String, String, String, Option<i64>)> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT a.id, a.content_hash, l.path, a.width
             FROM assets a JOIN locations l ON l.asset_id = a.id
             WHERE a.kind = 'image' AND l.status = 'present'",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        for row in rows {
            image_assets.push(row?);
        }
    }

    let mut jobs: Vec<(String, String, String, Option<i64>)> = Vec::new();
    for (id, hash, path, width) in image_assets {
        let thumb_file = thumbs::thumb_path(data_dir, &hash, thumbs::THUMB_SIZE);
        if width.is_some() && thumb_file.exists() {
            continue;
        }
        jobs.push((id, hash, path, width));
    }

    // Decode, resize and encode run in parallel; DB writes stay serial.
    let outcomes: Vec<(String, Option<thumbs::Dims>)> = jobs
        .par_iter()
        .map(|(id, hash, path, _width)| {
            let dims = thumbs::ensure_thumb(Path::new(path), hash, data_dir, thumbs::THUMB_SIZE).ok();
            (id.clone(), dims)
        })
        .collect();

    let mut dims_to_write: Vec<(String, u32, u32)> = Vec::new();
    for (id, dims) in outcomes {
        // Unreadable or unsupported image: no dimensions, UI shows a placeholder.
        let Some(dims) = dims else { continue };
        report.thumbs_generated += 1;
        dims_to_write.push((id, dims.width, dims.height));
    }
    if !dims_to_write.is_empty() {
        let tx = conn.transaction()?;
        for (id, width, height) in &dims_to_write {
            tx.execute(
                "UPDATE assets SET width = ?1, height = ?2 WHERE id = ?3",
                params![*width as i64, *height as i64, id],
            )?;
        }
        tx.commit()?;
    }

    // Asset sets: a folder row for every directory that holds indexed files.
    folders::sync_folders(conn, &now)?;
    // Full-text index: path words, tag names and folder summaries.
    crate::query::rebuild_fts(conn)?;

    Ok(report)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetRow {
    pub id: String,
    pub content_hash: String,
    pub rating: i64,
    pub path: String,
    pub status: String,
}

/// All live locations, ordered by path (for the CLI and tests).
pub fn list_assets(conn: &Connection) -> Result<Vec<AssetRow>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.content_hash, a.rating, l.path, l.status
         FROM assets a JOIN locations l ON l.asset_id = a.id
         WHERE l.status = 'present'
         ORDER BY l.path",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(AssetRow {
            id: r.get(0)?,
            content_hash: r.get(1)?,
            rating: r.get(2)?,
            path: r.get(3)?,
            status: r.get(4)?,
        })
    })?;
    rows.collect()
}

/// Assorted helpers for tests and future commands: path of `root` stays a `PathBuf`.
pub fn canonical_root(root: &Path) -> PathBuf {
    root.canonicalize().unwrap_or_else(|_| root.to_path_buf())
}
