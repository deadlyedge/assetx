//! Minimal CLI for hand-testing P1: `scan <dir>` and `ls`.

use std::path::PathBuf;
use std::process::ExitCode;

use assetx_core::{db, list_assets, scan_root};

const USAGE: &str = "usage: assetx-core [--db <path>] scan <dir> | ls";

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let mut db_path = db::default_db_path();

    while args.len() >= 2 && args[0] == "--db" {
        db_path = PathBuf::from(args[1].clone());
        args.drain(0..2);
    }

    let Some(cmd) = args.first().cloned() else {
        return Err(USAGE.to_string());
    };

    let mut conn = db::open(&db_path).map_err(|e| format!("open {}: {e}", db_path.display()))?;

    match cmd.as_str() {
        "scan" => {
            let Some(dir) = args.get(1) else {
                return Err("usage: assetx-core [--db <path>] scan <dir>".to_string());
            };
            let report = scan_root(&mut conn, &PathBuf::from(dir)).map_err(|e| e.to_string())?;
            println!("db: {}", db_path.display());
            println!("{}", serde_line(&report));
        }
        "ls" => {
            let rows = list_assets(&conn).map_err(|e| e.to_string())?;
            for r in rows {
                println!("{}\t{}\t{}\t{}", r.id, r.rating, r.content_hash, r.path);
            }
            println!("{} locations", list_assets(&conn).map_err(|e| e.to_string())?.len());
        }
        other => return Err(format!("unknown command: {other}\n{USAGE}")),
    }

    Ok(())
}

fn serde_line(r: &assetx_core::ScanReport) -> String {
    format!(
        "files_seen={} unchanged={} added={} moved={} copied={} edited={} missing={}",
        r.files_seen, r.unchanged, r.added, r.moved, r.copied, r.edited, r.missing
    )
}
