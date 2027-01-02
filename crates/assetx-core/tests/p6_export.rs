//! P6 acceptance tests: single-direction export to `.assetx.jsonl` — a `folder`
//! record first, then one `asset` record per file, every line valid against the
//! record schema, and re-exporting is idempotent.

use std::fs;
use std::path::{Path, PathBuf};

use assetx_core::{db, export, folders, query, scan_root_in};
use image::{Rgb, RgbImage};
use rusqlite::Connection;
use serde_json::Value;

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

fn lines(path: &Path) -> Vec<Value> {
    fs::read_to_string(path)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str::<Value>(l).unwrap())
        .collect()
}

fn asset_id(conn: &Connection, name: &str) -> String {
    query::search(conn, None, None)
        .unwrap()
        .into_iter()
        .find(|i| i.path.ends_with(name))
        .unwrap()
        .id
}

#[test]
fn export_writes_valid_folder_and_asset_records() {
    let mut fx = fixture();
    png(&fx.root.join("a").join("a1.png"), 1);
    png(&fx.root.join("a").join("a2.png"), 2);
    png(&fx.root.join("b").join("b1.png"), 3);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    let a1 = asset_id(&fx.conn, "a1.png");
    query::set_rating(&fx.conn, &[a1.clone()], 5).unwrap();
    query::set_flag(&fx.conn, &[a1.clone()], "pick").unwrap();
    query::add_tag(&fx.conn, &[a1], "秋色").unwrap();

    folders::set_summary(
        &fx.conn,
        &folders::list_sets(&fx.conn)
            .unwrap()
            .into_iter()
            .find(|s| s.name == "a")
            .unwrap()
            .uuid,
        "October set",
    )
    .unwrap();

    let report = export::export_all(&mut fx.conn).unwrap();
    assert_eq!(report.folders, 2, "sets a and b (lib holds no files directly)");
    assert_eq!(report.assets, 3);

    let path = fx.root.join("a").join(".assetx.jsonl");
    assert!(path.exists(), "{}", path.display());
    assert!(!fx.root.join("a").join(".assetx.jsonl.tmp").exists());

    let rows = lines(&path);
    assert_eq!(rows.len(), 3, "folder + two assets: {rows:?}");

    // Folder record first.
    let folder = &rows[0];
    assert_eq!(folder["t"], "folder");
    assert_eq!(folder["schema_ver"], "1.4");
    assert!(folder["folder_uuid"].as_str().unwrap().len() >= 26);
    assert_eq!(folder["summary"], "October set");
    for key in ["t", "schema_ver", "folder_uuid", "rev", "updated_at"] {
        assert!(folder.get(key).is_some(), "folder.{key} present");
    }

    // Asset records, sorted by name, with rating / flag / tags and rev.
    assert_eq!(rows[1]["t"], "asset");
    assert_eq!(rows[1]["name"], "a1.png");
    assert_eq!(rows[2]["name"], "a2.png");
    let hash = rows[1]["hash"].as_str().unwrap();
    assert!(hash.starts_with("blake3:") && hash.len() == 71, "{hash}");
    assert_eq!(rows[1]["rating"], 5);
    assert_eq!(rows[1]["flag"], "pick");
    assert_eq!(rows[1]["tags"], serde_json::json!(["秋色"]));
    assert_eq!(rows[1]["xmp_state"], "none");
    assert!(rows[1]["rev"].as_i64().unwrap() >= 3, "rating+flag+tag bumped rev");
    assert!(rows[1]["ext"].is_object());
    for key in ["t", "name", "hash", "rev", "updated_at"] {
        assert!(rows[1].get(key).is_some(), "asset.{key} present");
    }
    assert_eq!(rows[2]["rating"], 0);
    assert_eq!(rows[2]["flag"], "none");

    // Second export is byte-identical (compacted snapshot, no append growth).
    let before = fs::read_to_string(&path).unwrap();
    export::export_all(&mut fx.conn).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), before);

    // Edits show up on the next export.
    let a1_again = asset_id(&fx.conn, "a1.png");
    query::set_rating(&fx.conn, &[a1_again], 2).unwrap();
    export::export_all(&mut fx.conn).unwrap();
    let rows = lines(&path);
    assert_eq!(rows[1]["rating"], 2);
    assert!(rows[1]["rev"].as_i64().unwrap() >= 4);

    // The other folder got its own file.
    let b = lines(&fx.root.join("b").join(".assetx.jsonl"));
    assert_eq!(b.len(), 2);
    assert_eq!(b[1]["name"], "b1.png");
}
