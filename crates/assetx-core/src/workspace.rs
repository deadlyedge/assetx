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

/// Browse preset: asset sets on the left, one grid on the right.
pub fn browse() -> Workspace {
    Workspace {
        ver: VERSION,
        preset: "browse".to_string(),
        areas: vec![
            Area {
                id: "sets".to_string(),
                view: "core.sets".to_string(),
                x: 0,
                y: 0,
                w: 200,
                h: 1000,
                state: json!({}),
            },
            Area {
                id: "grid".to_string(),
                view: "core.grid".to_string(),
                x: 200,
                y: 0,
                w: 800,
                h: 1000,
                state: json!({"set": null, "mode": "waterfall"}),
            },
        ],
    }
}

/// Cull preset: two grids side by side for comparing asset sets.
pub fn cull() -> Workspace {
    Workspace {
        ver: VERSION,
        preset: "cull".to_string(),
        areas: vec![
            Area {
                id: "left".to_string(),
                view: "core.grid".to_string(),
                x: 0,
                y: 0,
                w: 500,
                h: 1000,
                state: json!({"set": null, "mode": "square"}),
            },
            Area {
                id: "right".to_string(),
                view: "core.grid".to_string(),
                x: 500,
                y: 0,
                w: 500,
                h: 1000,
                state: json!({"set": null, "mode": "waterfall"}),
            },
        ],
    }
}

/// Preset by name, falling back to `browse`.
pub fn preset(name: &str) -> Workspace {
    match name {
        "cull" => cull(),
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
    ws.areas.retain(|a| matches!(a.view.as_str(), "core.grid" | "core.sets"));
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
