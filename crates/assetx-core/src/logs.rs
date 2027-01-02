//! Activity log: what the user did, as plain text on disk.
//!
//! Logs are kept apart from **jobs** (background tasks in the `jobs` table of
//! `core.db`): a log is the human-readable history shown in the "tasks &
//! history" dialog, a job is a unit of work with state and progress.
//!
//! Layout: `<app dir>/logs/<YYYY-MM-DD>.log`, one file per day, one event per
//! line, `HH:MM:SS<TAB>text`.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::paths;

/// One log line: local time of day plus the message.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogEntry {
    pub at: String,
    pub text: String,
}

/// `(YYYY-MM-DD, HH:MM:SS)` in local time (UTC if the offset is unavailable).
fn now_parts() -> (String, String) {
    let now = OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc());
    let date = format!(
        "{:04}-{:02}-{:02}",
        now.year(),
        u8::from(now.month()),
        now.day()
    );
    let time = format!("{:02}:{:02}:{:02}", now.hour(), now.minute(), now.second());
    (date, time)
}

/// Path of the log file for one day inside `dir`.
pub fn day_path(dir: &Path, date: &str) -> PathBuf {
    dir.join(format!("{date}.log"))
}

/// Append one event to today's file inside `dir`; returns its `HH:MM:SS` stamp.
pub fn append_in(dir: &Path, text: &str) -> std::io::Result<String> {
    fs::create_dir_all(dir)?;
    let (date, time) = now_parts();
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(day_path(dir, &date))?;
    writeln!(file, "{time}\t{}", text.replace(['\n', '\r'], " "))?;
    Ok(time)
}

/// [`append_in`] for the real logs directory.
pub fn append(text: &str) -> std::io::Result<String> {
    append_in(&paths::logs_dir(), text)
}

/// The most recent `limit` events of a logs directory, oldest first. Missing
/// directory reads as "no history".
pub fn read_recent_in(dir: &Path, limit: usize) -> std::io::Result<Vec<LogEntry>> {
    let entries = match fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|ext| ext == "log"))
        .collect();
    // Day names sort chronologically.
    files.sort();

    let mut out: Vec<LogEntry> = Vec::new();
    for path in files.iter().rev() {
        let text = fs::read_to_string(path).unwrap_or_default();
        let mut day: Vec<LogEntry> = text
            .lines()
            .filter_map(|line| {
                line.split_once('\t').map(|(at, text)| LogEntry {
                    at: at.to_string(),
                    text: text.to_string(),
                })
            })
            .collect();
        day.append(&mut out);
        out = day;
        if out.len() >= limit {
            break;
        }
    }
    let skip = out.len().saturating_sub(limit);
    Ok(out.split_off(skip))
}

/// [`read_recent_in`] for the real logs directory.
pub fn read_recent(limit: usize) -> std::io::Result<Vec<LogEntry>> {
    read_recent_in(&paths::logs_dir(), limit)
}
