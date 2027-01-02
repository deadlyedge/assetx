//! P7 acceptance tests: the activity log is plain text on disk, one file per
//! day, and stays separate from the `jobs` table.

use std::fs;

use assetx_core::logs;

#[test]
fn one_file_per_day_and_recent_entries_span_days() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();

    // Today's file is created on first append.
    let stamp = logs::append_in(dir, "scan C:/lib → seen 3, added 3").unwrap();
    assert_eq!(stamp.len(), 8, "HH:MM:SS stamp: {stamp}");
    let today: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(today.len(), 1);
    assert!(today[0].ends_with(".log"), "file name: {:?}", today[0]);
    assert_eq!(today[0].len(), "YYYY-MM-DD.log".len());

    // A second event goes into the same file, not a second file.
    logs::append_in(dir, "sync: wrote 1 folders, 3 assets").unwrap();
    assert_eq!(fs::read_dir(dir).unwrap().count(), 1);

    // Seed an older day and check the reader walks files oldest-first.
    fs::write(
        logs::day_path(dir, "2000-01-01"),
        "00:00:01\tolder event\n",
    )
    .unwrap();
    let recent = logs::read_recent_in(dir, 2).unwrap();
    assert_eq!(recent.len(), 2);
    assert_eq!(recent[0].text, "scan C:/lib → seen 3, added 3");
    assert_eq!(recent[1].text, "sync: wrote 1 folders, 3 assets");

    let all = logs::read_recent_in(dir, 10).unwrap();
    assert_eq!(all.len(), 3);
    assert_eq!(all[0].text, "older event");

    // A missing logs directory reads as empty history.
    assert!(logs::read_recent_in(&dir.join("nope"), 10).unwrap().is_empty());
}
