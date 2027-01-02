//! P5 acceptance tests: the workspace layout is local settings — it survives a
//! restart (save + load round trip) and never lands in `.assetx.jsonl`.

use assetx_core::workspace;

#[test]
fn round_trip_keeps_layout_and_selected_sets() {
    let tmp = tempfile::tempdir().unwrap();
    let mut ws = workspace::browse();
    ws.preset = "mine".to_string();
    // areas[2] is the grid in the browse preset (sets, filter, grid, preview, meta)
    ws.areas[2].state = serde_json::json!({"set": "01J9-uuid", "mode": "square"});
    ws.areas.push(workspace::Area {
        id: "grid2".to_string(),
        view: "core.grid".to_string(),
        x: 600,
        y: 0,
        w: 400,
        h: 1000,
        state: serde_json::json!({"set": null, "mode": "waterfall"}),
    });

    workspace::save(tmp.path(), &ws).unwrap();
    let loaded = workspace::load(tmp.path());
    assert_eq!(loaded, workspace::normalize(ws));
    assert_eq!(loaded.areas.len(), 6);
    assert_eq!(loaded.areas[2].state["set"], "01J9-uuid");
    assert_eq!(loaded.preset, "mine");
}

#[test]
fn missing_or_broken_settings_fall_back_to_the_browse_preset() {
    let tmp = tempfile::tempdir().unwrap();
    assert_eq!(workspace::load(tmp.path()), workspace::browse());

    std::fs::write(workspace::workspace_path(tmp.path()), "{not json").unwrap();
    assert_eq!(workspace::load(tmp.path()), workspace::browse());
}

#[test]
fn normalize_clamps_rectangles_and_requires_a_grid() {
    let tmp = tempfile::tempdir().unwrap();
    let ws = workspace::Workspace {
        ver: 0,
        preset: "mine".to_string(),
        areas: vec![
            workspace::Area {
                id: "a".to_string(),
                view: "core.grid".to_string(),
                x: 900,
                y: -20,
                w: 500,
                h: 10,
                state: serde_json::json!({}),
            },
            workspace::Area {
                id: "b".to_string(),
                view: "unknown.view".to_string(),
                x: 0,
                y: 0,
                w: 100,
                h: 100,
                state: serde_json::json!({}),
            },
        ],
    };
    let out = workspace::normalize(ws);
    assert_eq!(out.ver, 1);
    assert_eq!(out.areas.len(), 1, "unknown views are dropped");
    let a = &out.areas[0];
    assert!(a.w >= workspace::MIN_SIZE && a.h >= workspace::MIN_SIZE);
    assert!(a.x + a.w <= 1000 && a.y >= 0);

    // A layout without any grid falls back to browse.
    let no_grid = workspace::Workspace {
        ver: 1,
        preset: "mine".to_string(),
        areas: vec![workspace::Area {
            id: "s".to_string(),
            view: "core.sets".to_string(),
            x: 0,
            y: 0,
            w: 200,
            h: 1000,
            state: serde_json::json!({}),
        }],
    };
    assert_eq!(workspace::normalize(no_grid), workspace::browse());
}
