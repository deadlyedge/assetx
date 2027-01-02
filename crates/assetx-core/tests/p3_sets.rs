//! P3 acceptance tests: asset sets are folders — registration, summaries and
//! rename (directory rename + path rewrite, asset identity untouched).

use std::fs;
use std::path::PathBuf;

use assetx_core::folders::{self, RenameError};
use assetx_core::{db, list_grid_in, scan_root_in};
use image::{Rgb, RgbImage};
use rusqlite::{params, Connection};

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

fn write_png(path: &PathBuf, width: u32, height: u32, seed: u8) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    let mut img = RgbImage::new(width, height);
    for (x, y, px) in img.enumerate_pixels_mut() {
        *px = Rgb([
            (x as u8).wrapping_add(seed),
            (y as u8).wrapping_add(seed).wrapping_mul(3),
            seed,
        ]);
    }
    img.save(path).unwrap();
}

#[test]
fn folders_become_sets_with_counts_and_filter_the_grid() {
    let mut fx = fixture();
    write_png(&fx.root.join("a.png"), 64, 64, 1);
    write_png(&fx.root.join("sub/b.png"), 64, 64, 2);
    write_png(&fx.root.join("sub/c.png"), 64, 64, 3);

    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    let sets = folders::list_sets(&fx.conn).unwrap();
    let sub = sets
        .iter()
        .find(|s| s.name == "sub")
        .expect("sub is an asset set");
    assert_eq!(sub.asset_count, 2);
    assert_eq!(sub.summary, "");

    let root_set = sets
        .iter()
        .find(|s| s.name == "lib")
        .expect("the root folder holding a.png is a set too");
    assert_eq!(root_set.asset_count, 1);

    assert_eq!(list_grid_in(&fx.conn, Some(&sub.uuid)).unwrap().len(), 2);
    assert_eq!(list_grid_in(&fx.conn, None).unwrap().len(), 3);
    assert!(list_grid_in(&fx.conn, Some("no-such-set")).unwrap().is_empty());
}

#[test]
fn editing_a_summary_bumps_rev() {
    let mut fx = fixture();
    write_png(&fx.root.join("sub/a.png"), 64, 64, 1);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    let uuid = folders::list_sets(&fx.conn).unwrap()[0].uuid.clone();
    folders::set_summary(&fx.conn, &uuid, "October trip to the west").unwrap();
    folders::set_summary(&fx.conn, &uuid, "October trip to the west, second pass").unwrap();

    let set = folders::list_sets(&fx.conn)
        .unwrap()
        .into_iter()
        .find(|s| s.uuid == uuid)
        .unwrap();
    assert!(set.summary.starts_with("October trip"));
    let rev: i64 = fx
        .conn
        .query_row("SELECT rev FROM folders WHERE uuid = ?1", params![uuid], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(rev, 2);
}

#[test]
fn rename_renames_the_directory_and_rewrites_paths() {
    let mut fx = fixture();
    write_png(&fx.root.join("sub/a.png"), 64, 64, 1);
    write_png(&fx.root.join("sub/inner/b.png"), 64, 64, 2);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    let sub = folders::list_sets(&fx.conn)
        .unwrap()
        .into_iter()
        .find(|s| s.name == "sub")
        .unwrap();
    folders::set_summary(&fx.conn, &sub.uuid, "kept across rename").unwrap();
    let asset_id = list_grid_in(&fx.conn, Some(&sub.uuid)).unwrap()[0].id.clone();
    fx.conn
        .execute(
            "UPDATE assets SET rating = 4 WHERE id = ?1",
            params![asset_id],
        )
        .unwrap();

    let new_path = folders::rename_set(&mut fx.conn, &sub.uuid, "renamed").unwrap();
    assert!(new_path.ends_with("renamed"));
    assert!(fx.root.join("renamed").is_dir());
    assert!(!fx.root.join("sub").exists());

    // Folder rows follow the rename, nested ones included; summary survives.
    let sets = folders::list_sets(&fx.conn).unwrap();
    let renamed = sets.iter().find(|s| s.uuid == sub.uuid).unwrap();
    assert_eq!(renamed.name, "renamed");
    assert_eq!(renamed.summary, "kept across rename");
    assert_eq!(renamed.asset_count, 1);
    let inner = sets.iter().find(|s| s.name == "inner").unwrap();
    assert!(inner.path.replace('\\', "/").ends_with("renamed/inner"));

    // Locations follow the rename; assets keep id and rating.
    let items = list_grid_in(&fx.conn, Some(&sub.uuid)).unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].id, asset_id);
    assert!(items[0].path.replace('\\', "/").ends_with("renamed/a.png"));
    let rating: i64 = fx
        .conn
        .query_row(
            "SELECT rating FROM assets WHERE id = ?1",
            params![asset_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rating, 4);

    // A rescan sees nothing new: paths were rewritten, not re-discovered.
    let report = scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    assert_eq!(report.unchanged, 2, "{report:?}");
    assert_eq!(report.added + report.moved + report.copied + report.missing, 0);
}

#[test]
fn rename_rejects_bad_names_and_existing_targets() {
    let mut fx = fixture();
    write_png(&fx.root.join("sub/a.png"), 64, 64, 1);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    let uuid = folders::list_sets(&fx.conn)
        .unwrap()
        .into_iter()
        .find(|s| s.name == "sub")
        .unwrap()
        .uuid;

    for bad in ["", "   ", ".", "..", "a/b", "a\\b"] {
        let err = folders::rename_set(&mut fx.conn, &uuid, bad).unwrap_err();
        assert!(matches!(err, RenameError::Invalid(_)), "{bad:?} -> {err}");
    }

    fs::create_dir_all(fx.root.join("taken")).unwrap();
    let err = folders::rename_set(&mut fx.conn, &uuid, "taken").unwrap_err();
    assert!(matches!(err, RenameError::Exists(_)), "{err}");

    let err = folders::rename_set(&mut fx.conn, "no-such-set", "x").unwrap_err();
    assert!(matches!(err, RenameError::NotFound), "{err}");
}

#[test]
fn remove_set_drops_folder_and_orphaned_assets_only() {
    let mut fx = fixture();
    write_png(&fx.root.join("a.png"), 64, 64, 1);
    write_png(&fx.root.join("sub/b.png"), 64, 64, 2);
    write_png(&fx.root.join("sub/c.png"), 64, 64, 3);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    let sub = folders::list_sets(&fx.conn)
        .unwrap()
        .into_iter()
        .find(|s| s.name == "sub")
        .unwrap();
    assert!(folders::remove_set(&mut fx.conn, &sub.uuid).unwrap());

    let after = folders::list_sets(&fx.conn).unwrap();
    assert!(after.iter().all(|s| s.name != "sub"));
    assert_eq!(
        after.iter().find(|s| s.name == "lib").map(|s| s.asset_count),
        Some(1)
    );
    // Files on disk are untouched; a rescan registers the set again.
    assert!(fx.root.join("sub/b.png").is_file());
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    assert!(folders::list_sets(&fx.conn)
        .unwrap()
        .iter()
        .any(|s| s.name == "sub"));
}

#[test]
fn scanning_one_folder_keeps_other_folders_present() {
    let mut fx = fixture();
    write_png(&fx.root.join("a.png"), 64, 64, 1);
    write_png(&fx.root.join("sub/b.png"), 64, 64, 2);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();

    // "Add folder": scanning a single folder must leave the rest of the library alone.
    scan_root_in(&mut fx.conn, &fx.root.join("sub"), &fx.data_dir).unwrap();

    let present: i64 = fx
        .conn
        .query_row(
            "SELECT COUNT(*) FROM locations WHERE status = 'present'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(present, 2);
    let sets = folders::list_sets(&fx.conn).unwrap();
    let counts: Vec<(&str, i64)> = sets
        .iter()
        .map(|s| (s.name.as_str(), s.asset_count))
        .collect();
    assert!(counts.contains(&("lib", 1)));
    assert!(counts.contains(&("sub", 1)));
}
