//! Workspace layout (whitepaper v0.6, sections 10.2 and 10.6).
//!
//! Coordinates are per-mille of the workspace. The layout is local user
//! settings: it lives in `workspace.json` under the data directory and is
//! never written to `.assetx.jsonl`.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const VERSION: u32 = 1;
pub const MIN_SIZE: i64 = 120;

/// Views the workspace knows how to render.
pub const VIEWS: [&str; 7] = [
    "core.grid",
    "core.sets",
    "core.filter",
    "core.preview",
    "core.meta",
    "core.similar",
    "core.rel",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Area {
    pub id: String,
    /// View id: `core.grid` or `core.sets`.
    pub view: String,
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    #[serde(default)]
    pub state: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Workspace {
    pub ver: u32,
    /// Built-in preset this layout came from (`browse`, `cull`, `mine`), or the
    /// user's own layout.
    #[serde(default)]
    pub preset: String,
    pub areas: Vec<Area>,
}

fn area(id: &str, view: &str, x: i64, y: i64, w: i64, h: i64, state: Value) -> Area {
    Area {
        id: id.to_string(),
        view: view.to_string(),
        x,
        y,
        w,
        h,
        state,
    }
}

/// Browse preset, same rectangles as the layout prototype:
/// asset sets tree + filter on the left, grid in the middle, preview + meta on the right.
pub fn browse() -> Workspace {
    Workspace {
        ver: VERSION,
        preset: "browse".to_string(),
        areas: vec![
            area("sets", "core.sets", 0, 0, 190, 700, json!({})),
            area("filter", "core.filter", 0, 700, 190, 300, json!({})),
            area("grid", "core.grid", 190, 0, 590, 1000, json!({"set": null, "mode": "waterfall"})),
            area("preview", "core.preview", 780, 0, 220, 550, json!({})),
            area("meta", "core.meta", 780, 550, 220, 450, json!({})),
        ],
    }
}

/// Cull preset: big preview + meta on top, one wide grid below.
pub fn cull() -> Workspace {
    Workspace {
        ver: VERSION,
        preset: "cull".to_string(),
        areas: vec![
            area("preview", "core.preview", 0, 0, 700, 720, json!({})),
            area("meta", "core.meta", 700, 0, 300, 720, json!({})),
            area("grid", "core.grid", 0, 720, 1000, 280, json!({"set": null, "mode": "square"})),
        ],
    }
}

/// Version preset: grid on the left, similarity and relations on the right.
pub fn version() -> Workspace {
    Workspace {
        ver: VERSION,
        preset: "ver".to_string(),
        areas: vec![
            area("grid", "core.grid", 0, 0, 420, 1000, json!({"set": null, "mode": "square"})),
            area("similar", "core.similar", 420, 0, 580, 500, json!({})),
            area("rel", "core.rel", 420, 500, 580, 500, json!({})),
        ],
    }
}

/// Preset by name, falling back to `browse`.
pub fn preset(name: &str) -> Workspace {
    match name {
        "cull" => cull(),
        "ver" => version(),
        _ => browse(),
    }
}

pub fn workspace_path(data_dir: &Path) -> PathBuf {
    data_dir.join("workspace.json")
}

fn clamp_area(area: &mut Area) {
    area.w = area.w.clamp(MIN_SIZE, 1000);
    area.h = area.h.clamp(MIN_SIZE, 1000);
    area.x = area.x.clamp(0, 1000 - area.w);
    area.y = area.y.clamp(0, 1000 - area.h);
}

/// Keep a layout usable: non-empty, sane rectangles, at least one grid.
pub fn normalize(mut ws: Workspace) -> Workspace {
    ws.ver = VERSION;
    ws.areas.retain(|a| VIEWS.contains(&a.view.as_str()));
    if ws.areas.is_empty() || !ws.areas.iter().any(|a| a.view == "core.grid") {
        return browse();
    }
    for area in &mut ws.areas {
        clamp_area(area);
    }
    ws
}

/// Load the saved layout; missing or broken files fall back to the browse preset.
pub fn load(data_dir: &Path) -> Workspace {
    let Ok(text) = std::fs::read_to_string(workspace_path(data_dir)) else {
        return browse();
    };
    match serde_json::from_str::<Workspace>(&text) {
        Ok(ws) => normalize(ws),
        Err(_) => browse(),
    }
}

/// Save the layout atomically (temp file + rename).
pub fn save(data_dir: &Path, ws: &Workspace) -> std::io::Result<()> {
    std::fs::create_dir_all(data_dir)?;
    let dest = workspace_path(data_dir);
    let tmp = dest.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(&normalize(ws.clone()))
        .unwrap_or_else(|_| "{}".to_string());
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, &dest)?;
    Ok(())
}
