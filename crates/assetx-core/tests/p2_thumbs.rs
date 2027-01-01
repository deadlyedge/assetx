//! P2 acceptance tests: dimensions come from the header, thumbnails land in
//! `thumbs/<prefix>/<hash>_<size>.webp`, non-images and broken images degrade to
//! placeholders (no dims, no thumbnail).

use std::fs;
use std::path::{Path, PathBuf};

use assetx_core::{db, list_grid, scan_root_in, thumbs};
use image::{Rgb, RgbImage};
use rusqlite::Connection;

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

fn write_png(path: &Path, width: u32, height: u32, seed: u8) {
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
fn scan_reads_dims_and_makes_webp_thumbnails() {
    let mut fx = fixture();
    write_png(&fx.root.join("a.png"), 800, 600, 0);
    write_png(&fx.root.join("sub/b.png"), 300, 900, 10);
    fs::write(fx.root.join("notes.txt"), b"hello").unwrap();
    fs::write(fx.root.join("broken.jpg"), b"not an image").unwrap();

    let report = scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    assert_eq!(report.added, 4, "{report:?}");
    assert_eq!(report.thumbs_generated, 2, "{report:?}");

    let grid = list_grid(&fx.conn).unwrap();
    let a = grid.iter().find(|g| g.path.ends_with("a.png")).unwrap();
    assert_eq!((a.width, a.height), (Some(800), Some(600)));

    let b = grid.iter().find(|g| g.path.ends_with("b.png")).unwrap();
    assert_eq!((b.width, b.height), (Some(300), Some(900)));

    let thumb = thumbs::thumb_path(&fx.data_dir, &a.content_hash, thumbs::THUMB_SIZE);
    assert!(thumb.exists(), "thumb at {}", thumb.display());
    assert!(thumb.to_string_lossy().ends_with("_400.webp"));
    let dims = thumbs::read_dims(&thumb).unwrap();
    assert_eq!((dims.width, dims.height), (400, 300), "800x600 -> 400x300");

    // Rescan: nothing is regenerated.
    let again = scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    assert_eq!(again.thumbs_generated, 0, "{again:?}");

    // Non-image and broken image degrade to placeholders.
    let notes = grid.iter().find(|g| g.path.ends_with("notes.txt")).unwrap();
    assert_eq!((notes.width, notes.height), (None, None));
    let broken = grid.iter().find(|g| g.path.ends_with("broken.jpg")).unwrap();
    assert_eq!(broken.width, None);
    assert!(!thumbs::thumb_path(&fx.data_dir, &broken.content_hash, thumbs::THUMB_SIZE).exists());
}

#[test]
fn editing_an_image_regenerates_dims_and_thumbnail() {
    let mut fx = fixture();
    let path = fx.root.join("a.png");
    write_png(&path, 400, 200, 1);
    scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    let before = list_grid(&fx.conn).unwrap()[0].clone();
    assert_eq!((before.width, before.height), (Some(400), Some(200)));

    write_png(&path, 1200, 1200, 2);
    let report = scan_root_in(&mut fx.conn, &fx.root, &fx.data_dir).unwrap();
    assert_eq!(report.edited, 1, "{report:?}");
    assert_eq!(report.thumbs_generated, 1, "{report:?}");

    let after = list_grid(&fx.conn).unwrap()[0].clone();
    assert_eq!(after.id, before.id, "in-place edit keeps the asset");
    assert_ne!(after.content_hash, before.content_hash);
    assert_eq!((after.width, after.height), (Some(1200), Some(1200)));
    assert!(thumbs::thumb_path(&fx.data_dir, &after.content_hash, thumbs::THUMB_SIZE).exists());
}
