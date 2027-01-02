//! P4 acceptance tests: query AST filters, full-text search (CJK two-character
//! and three-plus-character queries), facets, and rating / flag / tag edits.

use std::fs;
use std::path::{Path, PathBuf};

use assetx_core::{db, folders, query, scan_root_in};
use image::{Rgb, RgbImage};
use rusqlite::Connection;
use serde_json::{json, Value};

struct Fx {
    _tmp: tempfile::TempDir,
    root: PathBuf,
    data_dir: PathBuf,
    conn: Connection,
}

fn fixture() -> Fx {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("lib");
    let data_dir = tmp.path().join("data");
    fs::create_dir_all(&root).unwrap();
    let conn = db::open(&tmp.path().join("core.db")).unwrap();
    Fx {
        _tmp: tmp,
        root,
        data_dir,
        conn,
    }
}

fn png(path: &Path, seed: u8) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    let mut img = RgbImage::new(8, 8);
    for (x, y, px) in img.enumerate_pixels_mut() {
        *px = Rgb([(x as u8).wrapping_add(seed), y as u8, seed]);
    }
    img.save(path).unwrap();
}

fn names(conn: &Connection, q: Value) -> Vec<String> {
    query::search(conn, Some(&q), None)
        .unwrap()
        .into_iter()
        .map(|i| {
            Path::new(&i.path)
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned()
        })
        .collect()
}

fn id_of(conn: &Connection, name: &str) -> String {
    let all = query::search(conn, None, None).unwrap();
    all.into_iter()
        .find(|i| i.path.ends_with(name))
        .unwrap_or_else(|| panic!("no asset {name}"))
        .id
}

/// lib/川西/{a,b}.png and lib/poster/c.png, with ratings, a flag and two tags.
fn seeded() -> Fx {
    let mut fx = fixture();
    png(&fx.root.join("川西").join("a.png"), 1);
    png(&fx.root.join("川西").join("b.png"), 2);
    png(&fx.root.join("poster").join("c.png"), 3);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    let a = id_of(&fx.conn, "a.png");
    let c = id_of(&fx.conn, "c.png");
    query::set_rating(&fx.conn, &[a.clone(), c.clone()], 5).unwrap();
    query::set_rating(&fx.conn, &[c.clone()], 4).unwrap();
    let b = id_of(&fx.conn, "b.png");
    query::set_rating(&fx.conn, &[b], 2).unwrap();
    query::set_flag(&fx.conn, &[a.clone()], "pick").unwrap();
    query::add_tag(&fx.conn, &[a], "秋色").unwrap();
    query::add_tag(&fx.conn, &[c], "海报").unwrap();
    fx
}

#[test]
fn filters_compose_with_and_or_not() {
    let fx = seeded();
    let mut a = names(&fx.conn, json!({"field": "rating", "op": "gte", "value": 4}));
    a.sort();
    assert_eq!(a, vec!["a.png", "c.png"]);

    let mut b = names(
        &fx.conn,
        json!({"and": [
            {"field": "rating", "op": "gte", "value": 4},
            {"not": {"field": "tag", "op": "in", "value": ["秋色"]}}
        ]}),
    );
    b.sort();
    assert_eq!(b, vec!["c.png"]);

    let mut c = names(
        &fx.conn,
        json!({"or": [
            {"field": "flag", "op": "eq", "value": "pick"},
            {"field": "kind", "op": "eq", "value": "font"}
        ]}),
    );
    c.sort();
    assert_eq!(c, vec!["a.png"]);

    let d = names(&fx.conn, json!({"field": "tag", "op": "in", "value": ["海报"]}));
    assert_eq!(d, vec!["c.png"]);
}

#[test]
fn text_search_handles_short_and_long_queries() {
    let fx = seeded();
    // Two CJK characters: below the trigram floor, falls back to LIKE.
    let mut short = names(&fx.conn, json!({"field": "text", "op": "matches", "value": "川西"}));
    short.sort();
    assert_eq!(short, vec!["a.png", "b.png"]);

    // Tag name, two characters.
    let tag = names(&fx.conn, json!({"field": "text", "op": "matches", "value": "海报"}));
    assert_eq!(tag, vec!["c.png"]);

    // Six characters: goes through FTS5 MATCH on trigrams.
    let long = names(
        &fx.conn,
        json!({"field": "text", "op": "matches", "value": "poster"}),
    );
    assert_eq!(long, vec!["c.png"]);

    let none = names(&fx.conn, json!({"field": "text", "op": "matches", "value": "zzzz"}));
    assert!(none.is_empty());
}

#[test]
fn set_and_path_filters_select_one_folder() {
    let fx = seeded();
    let set = folders::list_sets(&fx.conn)
        .unwrap()
        .into_iter()
        .find(|s| s.name == "川西")
        .unwrap();

    let mut in_set = names(&fx.conn, json!({"field": "set", "op": "in", "value": [set.uuid]}));
    in_set.sort();
    assert_eq!(in_set, vec!["a.png", "b.png"]);

    let mut by_path = names(&fx.conn, json!({"field": "path", "op": "contains", "value": "川西"}));
    by_path.sort();
    assert_eq!(by_path, vec!["a.png", "b.png"]);

    // A set filter combines with a rating filter.
    let only_rated = names(
        &fx.conn,
        json!({"and": [
            {"field": "set", "op": "in", "value": [set.uuid]},
            {"field": "rating", "op": "gte", "value": 4}
        ]}),
    );
    assert_eq!(only_rated, vec!["a.png"]);
}

#[test]
fn facets_count_over_the_current_query() {
    let fx = seeded();
    let f = query::facets(
        &fx.conn,
        Some(&json!({"field": "rating", "op": "gte", "value": 4})),
        None,
    )
    .unwrap();
    assert_eq!(f.ratings, vec![(4, 1), (5, 1)]);
    assert_eq!(
        f.flags,
        vec![("none".to_string(), 1), ("pick".to_string(), 1)]
    );
    assert_eq!(
        f.tags,
        vec![("海报".to_string(), 1), ("秋色".to_string(), 1)]
    );
}

#[test]
fn edits_reflect_in_search_and_tags() {
    let fx = seeded();
    let a = id_of(&fx.conn, "a.png");
    let b = id_of(&fx.conn, "b.png");

    query::set_rating(&fx.conn, &[a.clone()], 1).unwrap();
    let mut rated = names(&fx.conn, json!({"field": "rating", "op": "gte", "value": 4}));
    rated.sort();
    assert_eq!(rated, vec!["c.png"]);

    query::set_flag(&fx.conn, &[a.clone()], "reject").unwrap();
    let rejected = names(&fx.conn, json!({"field": "flag", "op": "eq", "value": "reject"}));
    assert_eq!(rejected, vec!["a.png"]);

    query::add_tag(&fx.conn, &[b.clone()], "秋色").unwrap();
    let mut tagged = names(&fx.conn, json!({"field": "tag", "op": "in", "value": ["秋色"]}));
    tagged.sort();
    assert_eq!(tagged, vec!["a.png", "b.png"]);
    assert_eq!(query::tags_of(&fx.conn, &b).unwrap(), vec!["秋色".to_string()]);

    query::remove_tag(&fx.conn, &[a], "秋色").unwrap();
    let tagged = names(&fx.conn, json!({"field": "tag", "op": "in", "value": ["秋色"]}));
    assert_eq!(tagged, vec!["b.png"]);

    // The new tag is in the full-text index as well.
    let by_text = names(&fx.conn, json!({"field": "text", "op": "matches", "value": "秋色"}));
    assert_eq!(by_text, vec!["b.png"]);

    let tags = query::list_tags(&fx.conn).unwrap();
    assert!(tags.iter().any(|(name, count)| name == "秋色" && *count == 1));
}
