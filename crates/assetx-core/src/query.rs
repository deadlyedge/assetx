//! Query AST compiled to SQL (whitepaper v0.6, section 7), plus rating / flag /
//! tag mutations and facet counts.

use std::path::MAIN_SEPARATOR;

use rusqlite::types::Value as Sql;
use rusqlite::{params, params_from_iter, Connection};
use serde_json::Value;

use crate::db;
use crate::grid::GridItem;

#[derive(Debug)]
pub enum QueryError {
    Invalid(String),
    Db(rusqlite::Error),
}

impl From<rusqlite::Error> for QueryError {
    fn from(e: rusqlite::Error) -> Self {
        QueryError::Db(e)
    }
}

impl std::fmt::Display for QueryError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            QueryError::Invalid(m) => write!(f, "invalid query: {m}"),
            QueryError::Db(e) => write!(f, "database error: {e}"),
        }
    }
}

impl std::error::Error for QueryError {}

fn as_str(value: &Value) -> Result<String, QueryError> {
    value
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| QueryError::Invalid("expected a string value".to_string()))
}

fn as_list(value: &Value) -> Result<Vec<String>, QueryError> {
    match value {
        Value::Array(items) => items.iter().map(as_str).collect(),
        Value::String(s) => Ok(vec![s.clone()]),
        _ => Err(QueryError::Invalid("expected a string or an array".to_string())),
    }
}

fn placeholders(n: usize) -> String {
    vec!["?"; n].join(",")
}

/// Compile one AST node. Appends bind parameters in textual order.
pub fn compile(node: &Value, out: &mut Vec<Sql>) -> Result<String, QueryError> {
    let obj = node
        .as_object()
        .ok_or_else(|| QueryError::Invalid("query node must be an object".to_string()))?;

    for (key, joiner) in [("and", " AND "), ("or", " OR ")] {
        if let Some(children) = obj.get(key) {
            let list = children
                .as_array()
                .ok_or_else(|| QueryError::Invalid(format!("{key} takes an array")))?;
            let mut parts = Vec::new();
            for child in list {
                parts.push(compile(child, out)?);
            }
            if parts.is_empty() {
                return Ok(if joiner.contains("OR") { "0" } else { "1" }.to_string());
            }
            return Ok(format!("({})", parts.join(joiner)));
        }
    }
    if let Some(child) = obj.get("not") {
        return Ok(format!("(NOT {})", compile(child, out)?));
    }

    let field = obj
        .get("field")
        .and_then(Value::as_str)
        .ok_or_else(|| QueryError::Invalid("missing field".to_string()))?;
    let op = obj.get("op").and_then(Value::as_str).unwrap_or("eq");
    let value = obj.get("value").cloned().unwrap_or(Value::Null);

    match field {
        "kind" | "flag" | "color_label" | "mime" => {
            let col = match field {
                "kind" => "a.kind",
                "flag" => "a.flag",
                "color_label" => "a.color_label",
                _ => "a.mime",
            };
            match op {
                "eq" => {
                    out.push(Sql::Text(as_str(&value)?));
                    Ok(format!("{col} = ?"))
                }
                "ne" => {
                    out.push(Sql::Text(as_str(&value)?));
                    Ok(format!("{col} <> ?"))
                }
                "in" => {
                    let items = as_list(&value)?;
                    if items.is_empty() {
                        return Ok("0".to_string());
                    }
                    for item in &items {
                        out.push(Sql::Text(item.clone()));
                    }
                    Ok(format!("{col} IN ({})", placeholders(items.len())))
                }
                other => Err(QueryError::Invalid(format!("unsupported op on {field}: {other}"))),
            }
        }
        "rating" => {
            let n = value
                .as_i64()
                .ok_or_else(|| QueryError::Invalid("rating takes a number".to_string()))?;
            let sql_op = match op {
                "eq" => "=",
                "gte" => ">=",
                "lte" => "<=",
                "gt" => ">",
                "lt" => "<",
                other => return Err(QueryError::Invalid(format!("unsupported op on rating: {other}"))),
            };
            out.push(Sql::Integer(n));
            Ok(format!("a.rating {sql_op} ?"))
        }
        "tag" => {
            let names = as_list(&value)?;
            if names.is_empty() {
                return Ok("0".to_string());
            }
            for name in &names {
                out.push(Sql::Text(name.clone()));
            }
            Ok(format!(
                "EXISTS (SELECT 1 FROM asset_tags at JOIN tags t ON t.id = at.tag_id \
                 WHERE at.asset_id = a.id AND t.name IN ({}))",
                placeholders(names.len())
            ))
        }
        "set" => {
            let uuids = as_list(&value)?;
            if uuids.is_empty() {
                return Ok("0".to_string());
            }
            for uuid in &uuids {
                out.push(Sql::Text(uuid.clone()));
            }
            let sep = Sql::Text(MAIN_SEPARATOR.to_string());
            out.push(sep.clone());
            out.push(sep);
            // Direct children of the folder only.
            Ok(format!(
                "EXISTS (SELECT 1 FROM folders f WHERE f.uuid IN ({}) \
                 AND l.path LIKE f.path || ? || '%' \
                 AND instr(substr(l.path, LENGTH(f.path) + 2), ?) = 0)",
                placeholders(uuids.len())
            ))
        }
        "path" => {
            let needle = as_str(&value)?;
            match op {
                "contains" => {
                    out.push(Sql::Text(format!("%{needle}%")));
                    Ok("l.path LIKE ?".to_string())
                }
                other => Err(QueryError::Invalid(format!("unsupported op on path: {other}"))),
            }
        }
        "text" => {
            let needle = as_str(&value)?;
            if needle.chars().count() >= 3 {
                out.push(Sql::Text(format!("\"{}\"", needle.replace('"', "\"\""))));
                Ok("a.id IN (SELECT asset_id FROM assets_fts WHERE assets_fts MATCH ?)".to_string())
            } else {
                // FTS5 trigram needs three characters; shorter queries fall back to LIKE.
                out.push(Sql::Text(format!("%{needle}%")));
                Ok("a.id IN (SELECT asset_id FROM assets_fts WHERE body LIKE ?)".to_string())
            }
        }
        other => Err(QueryError::Invalid(format!("unsupported field: {other}"))),
    }
}

fn where_clause(
    q: Option<&Value>,
    set: Option<&str>,
    out: &mut Vec<Sql>,
) -> Result<String, QueryError> {
    let mut clauses = vec!["l.status = 'present'".to_string()];
    if let Some(q) = q {
        clauses.push(compile(q, out)?);
    }
    if let Some(uuid) = set {
        let node = serde_json::json!({"field": "set", "op": "in", "value": [uuid]});
        clauses.push(compile(&node, out)?);
    }
    Ok(clauses.join(" AND "))
}

/// Run a query (plus an optional asset-set filter) and return grid rows.
pub fn search(
    conn: &Connection,
    q: Option<&Value>,
    set: Option<&str>,
) -> Result<Vec<GridItem>, QueryError> {
    let mut params: Vec<Sql> = Vec::new();
    let filter = where_clause(q, set, &mut params)?;
    let sql = format!(
        "SELECT a.id, a.content_hash, a.kind, a.width, a.height, l.path, a.rating, a.flag
         FROM assets a JOIN locations l ON l.asset_id = a.id
         WHERE {filter}
         ORDER BY l.path"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(params.iter()), |r| {
        Ok(GridItem {
            id: r.get(0)?,
            content_hash: r.get(1)?,
            kind: r.get(2)?,
            width: r.get(3)?,
            height: r.get(4)?,
            path: r.get(5)?,
            rating: r.get(6)?,
            flag: r.get(7)?,
        })
    })?;
    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Facets {
    pub ratings: Vec<(i64, i64)>,
    pub flags: Vec<(String, i64)>,
    pub tags: Vec<(String, i64)>,
}

/// Counts per rating, flag and tag over the current query (facets share the query path).
pub fn facets(conn: &Connection, q: Option<&Value>, set: Option<&str>) -> Result<Facets, QueryError> {
    let mut params: Vec<Sql> = Vec::new();
    let filter = where_clause(q, set, &mut params)?;

    let mut ratings = Vec::new();
    {
        let sql = format!(
            "SELECT a.rating, COUNT(*) FROM assets a JOIN locations l ON l.asset_id = a.id
             WHERE {filter} GROUP BY a.rating ORDER BY a.rating"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(params.iter()), |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            ratings.push(row?);
        }
    }

    let mut flags = Vec::new();
    {
        let sql = format!(
            "SELECT a.flag, COUNT(*) FROM assets a JOIN locations l ON l.asset_id = a.id
             WHERE {filter} GROUP BY a.flag ORDER BY a.flag"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(params.iter()), |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            flags.push(row?);
        }
    }

    let mut tags = Vec::new();
    {
        let sql = format!(
            "SELECT t.name, COUNT(*) FROM assets a
             JOIN locations l ON l.asset_id = a.id
             JOIN asset_tags at ON at.asset_id = a.id
             JOIN tags t ON t.id = at.tag_id
             WHERE {filter} GROUP BY t.name ORDER BY COUNT(*) DESC, t.name LIMIT 12"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(params.iter()), |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            tags.push(row?);
        }
    }

    Ok(Facets {
        ratings,
        flags,
        tags,
    })
}

/// Rebuild the full-text index: path, tag names and ancestor folder summaries.
pub fn rebuild_fts(conn: &Connection) -> rusqlite::Result<()> {
    let sep = MAIN_SEPARATOR;
    conn.execute("DELETE FROM assets_fts", [])?;
    conn.execute(
        &format!(
            "INSERT INTO assets_fts(asset_id, body)
             SELECT a.id,
                    l.path || ' ' ||
                    COALESCE((SELECT group_concat(t.name, ' ') FROM asset_tags at
                              JOIN tags t ON t.id = at.tag_id WHERE at.asset_id = a.id), '') || ' ' ||
                    COALESCE((SELECT group_concat(f.summary, ' ') FROM folders f
                              WHERE l.path LIKE f.path || '{sep}' || '%'), '')
             FROM assets a JOIN locations l ON l.asset_id = a.id
             WHERE l.status = 'present'"
        ),
        [],
    )?;
    Ok(())
}

pub fn set_rating(conn: &Connection, ids: &[String], rating: i64) -> rusqlite::Result<()> {
    let now = db::now_iso();
    for id in ids {
        conn.execute(
            "UPDATE assets SET rating = ?1, rev = rev + 1, updated_at = ?2 WHERE id = ?3",
            params![rating, now, id],
        )?;
    }
    Ok(())
}

pub fn set_flag(conn: &Connection, ids: &[String], flag: &str) -> rusqlite::Result<()> {
    let now = db::now_iso();
    for id in ids {
        conn.execute(
            "UPDATE assets SET flag = ?1, rev = rev + 1, updated_at = ?2 WHERE id = ?3",
            params![flag, now, id],
        )?;
    }
    Ok(())
}

/// Add a tag (creating it when needed) to the given assets.
pub fn add_tag(conn: &Connection, ids: &[String], name: &str) -> rusqlite::Result<()> {
    let name = name.trim();
    if name.is_empty() {
        return Ok(());
    }
    conn.execute(
        "INSERT OR IGNORE INTO tags(id, name) VALUES (?1, ?2)",
        params![ulid::Ulid::generate().to_string(), name],
    )?;
    let tag_id: String = conn.query_row(
        "SELECT id FROM tags WHERE name = ?1",
        params![name],
        |r| r.get(0),
    )?;
    for id in ids {
        conn.execute(
            "INSERT OR IGNORE INTO asset_tags(asset_id, tag_id) VALUES (?1, ?2)",
            params![id, tag_id],
        )?;
        conn.execute(
            "UPDATE assets SET rev = rev + 1, updated_at = ?1 WHERE id = ?2",
            params![db::now_iso(), id],
        )?;
    }
    rebuild_fts(conn)?;
    Ok(())
}

/// Remove a tag from the given assets.
pub fn remove_tag(conn: &Connection, ids: &[String], name: &str) -> rusqlite::Result<()> {
    for id in ids {
        conn.execute(
            "DELETE FROM asset_tags WHERE asset_id = ?1
             AND tag_id IN (SELECT id FROM tags WHERE name = ?2)",
            params![id, name],
        )?;
    }
    rebuild_fts(conn)?;
    Ok(())
}

/// Tag names with usage counts.
pub fn list_tags(conn: &Connection) -> rusqlite::Result<Vec<(String, i64)>> {
    let mut stmt = conn.prepare(
        "SELECT t.name, COUNT(at.asset_id) FROM tags t
         LEFT JOIN asset_tags at ON at.tag_id = t.id
         GROUP BY t.id ORDER BY COUNT(at.asset_id) DESC, t.name",
    )?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
    rows.collect()
}

/// Tags of one asset.
pub fn tags_of(conn: &Connection, asset_id: &str) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT t.name FROM asset_tags at JOIN tags t ON t.id = at.tag_id
         WHERE at.asset_id = ?1 ORDER BY t.name",
    )?;
    let rows = stmt.query_map(params![asset_id], |r| r.get::<_, String>(0))?;
    rows.collect()
}
