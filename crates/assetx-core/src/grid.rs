//! Read model for the asset grid (P2/P3): one row per present location, with the
//! dimensions the waterfall needs before any thumbnail is decoded, optionally
//! filtered to a single asset set.

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};

#[derive(Debug, Clone)]
pub struct GridItem {
    pub id: String,
    pub content_hash: String,
    pub kind: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub path: String,
}

/// All live locations ordered by path.
pub fn list_grid(conn: &Connection) -> Result<Vec<GridItem>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.content_hash, a.kind, a.width, a.height, l.path
         FROM assets a JOIN locations l ON l.asset_id = a.id
         WHERE l.status = 'present'
         ORDER BY l.path",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(GridItem {
            id: r.get(0)?,
            content_hash: r.get(1)?,
            kind: r.get(2)?,
            width: r.get(3)?,
            height: r.get(4)?,
            path: r.get(5)?,
        })
    })?;
    rows.collect()
}

/// Live locations directly inside one asset set (`None` = the whole library).
/// An unknown set uuid yields an empty list.
pub fn list_grid_in(
    conn: &Connection,
    set_uuid: Option<&str>,
) -> Result<Vec<GridItem>, rusqlite::Error> {
    let Some(uuid) = set_uuid else {
        return list_grid(conn);
    };
    let dir: Option<String> = conn
        .query_row(
            "SELECT path FROM folders WHERE uuid = ?1",
            params![uuid],
            |r| r.get(0),
        )
        .optional()?;
    let Some(dir) = dir else {
        return Ok(Vec::new());
    };
    let items = list_grid(conn)?;
    Ok(items
        .into_iter()
        .filter(|item| {
            Path::new(&item.path)
                .parent()
                .map(|p| p.to_string_lossy() == dir.as_str())
                .unwrap_or(false)
        })
        .collect())
}
