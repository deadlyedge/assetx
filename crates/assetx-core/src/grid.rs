//! Read model for the asset grid (P2): one row per present location, with the
//! dimensions the waterfall needs before any thumbnail is decoded.

use rusqlite::Connection;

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
