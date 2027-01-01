//! P1 acceptance tests: scanning plus the identity rules (rating survives move,
//! rename and in-place edit) from whitepaper v0.6, sections 6 and 12.3.

use std::fs;
use std::path::{Path, PathBuf};

use assetx_core::{db, list_assets, scan_root, ScanReport};
use rusqlite::{params, Connection};

struct Fixture {
    _tmp: tempfile::TempDir,
    root: PathBuf,
    conn: Connection,
}

fn fixture() -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("lib");
    fs::create_dir_all(&root).unwrap();
    let conn = db::open(&tmp.path().join("core.db")).unwrap();
    Fixture {
        _tmp: tmp,
        root,
        conn,
    }
}

impl Fixture {
    fn write(&self, rel: &str, content: &[u8]) -> PathBuf {
        let path = self.root.join(rel);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&path, content).unwrap();
        path
    }

    fn scan(&mut self) -> ScanReport {
        scan_root(&mut self.conn, &self.root).unwrap()
    }

    fn paths(&self) -> Vec<String> {
        list_assets(&self.conn)
            .unwrap()
            .into_iter()
            .map(|a| a.path.replace('\\', "/"))
            .collect()
    }

    fn asset_id_for(&self, rel: &str) -> String {
        let needle = rel.replace('\\', "/");
        list_assets(&self.conn)
            .unwrap()
            .into_iter()
            .find(|a| a.path.replace('\\', "/").ends_with(&needle))
            .unwrap_or_else(|| panic!("no asset for {needle}"))
            .id
    }

    fn count(&self, sql: &str) -> i64 {
        self.conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn rate(&self, id: &str, rating: i64) {
        self.conn
            .execute(
                "UPDATE assets SET rating = ?1 WHERE id = ?2",
                params![rating, id],
            )
            .unwrap();
    }

    fn tag(&self, id: &str, tag_id: &str, name: &str) {
        self.conn
            .execute(
                "INSERT OR IGNORE INTO tags(id, name) VALUES (?1, ?2)",
                params![tag_id, name],
            )
            .unwrap();
        self.conn
            .execute(
                "INSERT OR IGNORE INTO asset_tags(asset_id, tag_id) VALUES (?1, ?2)",
                params![id, tag_id],
            )
            .unwrap();
    }
}

fn assert_report(r: &ScanReport, f: impl FnOnce(&ScanReport) -> bool, what: &str) {
    assert!(f(r), "{what}: got {r:?}");
}

#[test]
fn scan_creates_assets_and_rescan_is_unchanged() {
    let mut fx = fixture();
    fx.write("a.jpg", b"alpha");
    fx.write("sub/b.png", b"bravo");

    let first = fx.scan();
    assert_report(&first, |r| r.added == 2 && r.unchanged == 0, "first scan");
    assert_eq!(first.files_seen, 2);

    let second = fx.scan();
    assert_report(
        &second,
        |r| r.added == 0 && r.moved == 0 && r.copied == 0 && r.edited == 0 && r.unchanged == 2,
        "rescan",
    );

    let rows = list_assets(&fx.conn).unwrap();
    assert_eq!(rows.len(), 2);
    for row in &rows {
        assert!(row.content_hash.starts_with("blake3:"), "{}", row.content_hash);
        assert_eq!(row.content_hash.len(), "blake3:".len() + 64);
    }
}

#[test]
fn rename_keeps_the_same_asset_and_its_rating() {
    let mut fx = fixture();
    fx.write("a.jpg", b"alpha");
    fx.scan();

    let id = fx.asset_id_for("a.jpg");
    fx.rate(&id, 5);

    fs::rename(fx.root.join("a.jpg"), fx.root.join("renamed.jpg")).unwrap();
    let report = fx.scan();
    assert_report(
        &report,
        |r| r.moved == 1 && r.added == 0 && r.copied == 0 && r.missing == 0,
        "rename",
    );

    let rows = list_assets(&fx.conn).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, id, "same asset after rename");
    assert_eq!(rows[0].rating, 5, "rating survives rename");
    assert!(rows[0].path.ends_with("renamed.jpg"));
}

#[test]
fn move_across_directories_keeps_the_same_asset() {
    let mut fx = fixture();
    fx.write("sub/a.jpg", b"alpha");
    fx.scan();
    let id = fx.asset_id_for("sub/a.jpg");

    fs::create_dir_all(fx.root.join("other")).unwrap();
    fs::rename(fx.root.join("sub/a.jpg"), fx.root.join("other/a.jpg")).unwrap();

    let report = fx.scan();
    assert_report(&report, |r| r.moved == 1 && r.added == 0, "move");

    let rows = list_assets(&fx.conn).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, id);
    assert!(rows[0].path.replace('\\', "/").ends_with("other/a.jpg"));
}

#[test]
fn edit_in_place_keeps_asset_rating_and_tags_and_records_history() {
    let mut fx = fixture();
    fx.write("a.jpg", b"alpha");
    fx.scan();
    let id = fx.asset_id_for("a.jpg");
    fx.rate(&id, 3);
    fx.tag(&id, "t1", "川西");

    let before = list_assets(&fx.conn).unwrap()[0].content_hash.clone();

    // In-place save: different bytes and a different size, so mtime granularity cannot hide it.
    fx.write("a.jpg", b"alpha-edited-with-more-bytes");
    let report = fx.scan();
    assert_report(
        &report,
        |r| r.edited == 1 && r.added == 0 && r.moved == 0 && r.copied == 0,
        "edit in place",
    );

    let rows = list_assets(&fx.conn).unwrap();
    assert_eq!(rows.len(), 1, "no new asset when there are no copies");
    assert_eq!(rows[0].id, id, "same asset after edit");
    assert_eq!(rows[0].rating, 3, "rating survives edit");
    assert_ne!(rows[0].content_hash, before, "hash updated");

    let history: (String, String, String) = fx
        .conn
        .query_row(
            "SELECT prev_hash, new_hash, reason FROM hash_history",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap();
    assert_eq!(history.0, before);
    assert_eq!(history.1, rows[0].content_hash);
    assert_eq!(history.2, "edited");

    assert_eq!(fx.count("SELECT COUNT(*) FROM asset_tags"), 1, "tags survive edit");
}

#[test]
fn edit_in_place_with_copies_splits_into_a_new_asset() {
    let mut fx = fixture();
    fx.write("a.jpg", b"same-bytes");
    fx.write("b.jpg", b"same-bytes");

    let first = fx.scan();
    assert_report(
        &first,
        |r| r.added == 1 && r.copied == 1,
        "two identical files share one asset",
    );

    let id = fx.asset_id_for("a.jpg");
    assert_eq!(fx.asset_id_for("b.jpg"), id);
    fx.rate(&id, 4);
    fx.tag(&id, "t1", "海报");

    fx.write("a.jpg", b"same-bytes-edited");
    let report = fx.scan();
    assert_report(&report, |r| r.edited == 1, "edit one of two copies");

    let rows = list_assets(&fx.conn).unwrap();
    assert_eq!(rows.len(), 2);

    let a = rows
        .iter()
        .find(|r| r.path.replace('\\', "/").ends_with("a.jpg"))
        .unwrap();
    let b = rows
        .iter()
        .find(|r| r.path.replace('\\', "/").ends_with("b.jpg"))
        .unwrap();

    assert_ne!(a.id, b.id, "the edited copy splits off");
    assert_ne!(a.content_hash, b.content_hash);
    assert_eq!(b.id, id, "the untouched copy keeps the original asset");
    assert_eq!(a.rating, 4, "rating copied onto the split asset");
    assert_eq!(b.rating, 4);
    assert_eq!(fx.count("SELECT COUNT(*) FROM hash_history"), 1);

    let a_tags = fx
        .conn
        .query_row(
            "SELECT COUNT(*) FROM asset_tags WHERE asset_id = ?1",
            params![a.id],
            |r| r.get::<_, i64>(0),
        )
        .unwrap();
    assert_eq!(a_tags, 1, "tags copied onto the split asset");
}

#[test]
fn copy_adds_a_location_and_deleting_marks_it_missing() {
    let mut fx = fixture();
    fx.write("a.jpg", b"alpha");
    fx.scan();
    let id = fx.asset_id_for("a.jpg");

    fs::copy(fx.root.join("a.jpg"), fx.root.join("copy-of-a.jpg")).unwrap();
    let report = fx.scan();
    assert_report(
        &report,
        |r| r.copied == 1 && r.added == 0 && r.moved == 0,
        "copy",
    );
    assert_eq!(fx.asset_id_for("copy-of-a.jpg"), id);
    assert_eq!(list_assets(&fx.conn).unwrap().len(), 2);

    fs::remove_file(fx.root.join("copy-of-a.jpg")).unwrap();
    let report = fx.scan();
    assert_report(&report, |r| r.missing == 1, "delete one copy");
    assert_eq!(list_assets(&fx.conn).unwrap().len(), 1);
    assert_eq!(fx.asset_id_for("a.jpg"), id);
}

#[test]
fn portable_layer_files_are_skipped() {
    let mut fx = fixture();
    fx.write("a.jpg", b"alpha");
    fx.write(".assetx.jsonl", b"{\"t\":\"folder\"}\n");
    fx.write(".assetx.d/shard.jpg", b"bravo");

    let report = fx.scan();
    assert_eq!(report.files_seen, 1, "only a.jpg is indexed: {report:?}");
    assert_eq!(report.added, 1);
    assert_eq!(fx.paths().len(), 1);
    assert!(fx.paths()[0].ends_with("a.jpg"));
}

#[test]
fn database_uses_wal_and_bundled_sqlite_has_fts5() {
    let fx = fixture();
    let mode: String = fx
        .conn
        .query_row("PRAGMA journal_mode", [], |r| r.get(0))
        .unwrap();
    assert_eq!(mode.to_lowercase(), "wal");

    fx.conn
        .execute_batch(
            "CREATE VIRTUAL TABLE fts_probe USING fts5(body, tokenize = 'trigram');
             INSERT INTO fts_probe(body) VALUES ('2026年10月川西秋色摄影');",
        )
        .unwrap();
    let hits: i64 = fx
        .conn
        .query_row(
            "SELECT COUNT(*) FROM fts_probe WHERE fts_probe MATCH '川西秋'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(hits, 1, "FTS5 trigram tokenizer works in the bundled SQLite");
}

#[test]
fn empty_root_and_non_ascii_paths_are_fine() {
    let mut fx = fixture();
    let report = fx.scan();
    assert_report(&report, |r| r.files_seen == 0 && r.added == 0, "empty root");

    let nested: PathBuf = fx.root.join("2026年10月川西秋色摄影").join("DSC00101.ARW");
    fs::create_dir_all(nested.parent().unwrap()).unwrap();
    fs::write(&nested, b"raw").unwrap();

    let report = fx.scan();
    assert_eq!(report.added, 1);
    let row = &list_assets(&fx.conn).unwrap()[0];
    assert!(Path::new(&row.path).exists());
    assert!(row.path.contains("2026年10月川西秋色摄影"));
}
