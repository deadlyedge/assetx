//! Generates the assetX application icon set (PNG, ICO, ICNS) from one master
//! PNG (by default the drawn artwork; pass `--source design/logo-ax.png`).
//!
//! Usage:
//! `cargo run -p assetx-core --example gen_icon -- <icons dir> [--source <png>]`

use std::fs;
use std::path::{Path, PathBuf};

use image::imageops::FilterType;
use image::{Rgba, RgbaImage};

const MASTER: u32 = 1024;
const ACCENT: Rgba<u8> = Rgba([240, 138, 60, 255]);
const INK: Rgba<u8> = Rgba([255, 255, 255, 255]);

fn inside_round(x: f32, y: f32, x0: f32, y0: f32, x1: f32, y1: f32, r: f32) -> bool {
    if x < x0 || x > x1 || y < y0 || y > y1 {
        return false;
    }
    let dx = ((x0 + r) - x).max(x - (x1 - r)).max(0.0);
    let dy = ((y0 + r) - y).max(y - (y1 - r)).max(0.0);
    dx * dx + dy * dy <= r * r
}

fn fill_round(img: &mut RgbaImage, x0: f32, y0: f32, x1: f32, y1: f32, r: f32, color: Rgba<u8>) {
    for y in 0..img.height() {
        for x in 0..img.width() {
            if inside_round(x as f32 + 0.5, y as f32 + 0.5, x0, y0, x1, y1, r) {
                img.put_pixel(x, y, color);
            }
        }
    }
}

fn master() -> RgbaImage {
    let mut img = RgbaImage::from_pixel(MASTER, MASTER, Rgba([0, 0, 0, 0]));
    // Background plate.
    fill_round(&mut img, 32.0, 32.0, 992.0, 992.0, 208.0, ACCENT);
    // Waterfall grid: one tall tile on the left, two stacked on the right.
    fill_round(&mut img, 224.0, 192.0, 496.0, 832.0, 40.0, INK);
    fill_round(&mut img, 536.0, 192.0, 800.0, 496.0, 40.0, INK);
    fill_round(&mut img, 536.0, 536.0, 800.0, 832.0, 40.0, INK);
    img
}

fn png_at(master: &RgbaImage, size: u32) -> Vec<u8> {
    let scaled = image::imageops::resize(master, size, size, FilterType::Lanczos3);
    let mut out = Vec::new();
    image::DynamicImage::ImageRgba8(scaled)
        .write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png)
        .expect("encode png");
    out
}

fn write_ico(path: &Path, blobs: &[(u32, Vec<u8>)]) {
    let count = blobs.len() as u16;
    let mut data = Vec::new();
    let mut offset = 6 + 16 * blobs.len();
    data.extend_from_slice(&0u16.to_le_bytes());
    data.extend_from_slice(&1u16.to_le_bytes());
    data.extend_from_slice(&count.to_le_bytes());
    for (size, blob) in blobs {
        let dim = if *size >= 256 { 0u8 } else { *size as u8 };
        data.push(dim);
        data.push(dim);
        data.push(0);
        data.push(0);
        data.extend_from_slice(&1u16.to_le_bytes());
        data.extend_from_slice(&32u16.to_le_bytes());
        data.extend_from_slice(&(blob.len() as u32).to_le_bytes());
        data.extend_from_slice(&(offset as u32).to_le_bytes());
        offset += blob.len();
    }
    for (_, blob) in blobs {
        data.extend_from_slice(blob);
    }
    fs::write(path, data).expect("write ico");
}

fn write_icns(path: &Path, blobs: &[(&[u8; 4], Vec<u8>)]) {
    let mut body = Vec::new();
    for (kind, blob) in blobs {
        body.extend_from_slice(*kind);
        body.extend_from_slice(&((blob.len() + 8) as u32).to_be_bytes());
        body.extend_from_slice(blob);
    }
    let mut data = Vec::new();
    data.extend_from_slice(b"icns");
    data.extend_from_slice(&((body.len() + 8) as u32).to_be_bytes());
    data.extend_from_slice(&body);
    fs::write(path, data).expect("write icns");
}

fn main() {
    let mut dir: Option<PathBuf> = None;
    let mut source: Option<PathBuf> = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--source" {
            source = args.next().map(PathBuf::from);
        } else {
            dir = Some(PathBuf::from(arg));
        }
    }
    let dir = dir.unwrap_or_else(|| PathBuf::from("apps/desktop/src-tauri/icons"));
    fs::create_dir_all(&dir).expect("create icons dir");
    let master = match source {
        Some(path) => {
            let loaded = image::open(&path).expect("open master icon");
            image::imageops::resize(
                &loaded.to_rgba8(),
                MASTER,
                MASTER,
                FilterType::Lanczos3,
            )
        }
        None => master(),
    };

    for (name, size) in [
        ("32x32.png", 32),
        ("128x128.png", 128),
        ("128x128@2x.png", 256),
        ("icon.png", 512),
        ("Square30x30Logo.png", 30),
        ("Square44x44Logo.png", 44),
        ("Square71x71Logo.png", 71),
        ("Square89x89Logo.png", 89),
        ("Square107x107Logo.png", 107),
        ("Square142x142Logo.png", 142),
        ("Square150x150Logo.png", 150),
        ("Square284x284Logo.png", 284),
        ("Square310x310Logo.png", 310),
        ("StoreLogo.png", 50),
    ] {
        fs::write(dir.join(name), png_at(&master, size)).expect("write png");
    }

    let ico_sizes = [16u32, 24, 32, 48, 64, 128, 256];
    let ico: Vec<(u32, Vec<u8>)> = ico_sizes
        .iter()
        .map(|s| (*s, png_at(&master, *s)))
        .collect();
    write_ico(&dir.join("icon.ico"), &ico);

    let icns: Vec<(&[u8; 4], Vec<u8>)> = vec![
        (b"icp4", png_at(&master, 16)),
        (b"icp5", png_at(&master, 32)),
        (b"icp6", png_at(&master, 64)),
        (b"ic07", png_at(&master, 128)),
        (b"ic08", png_at(&master, 256)),
        (b"ic09", png_at(&master, 512)),
        (b"ic10", png_at(&master, 1024)),
    ];
    write_icns(&dir.join("icon.icns"), &icns);

    println!("wrote icons to {}", dir.display());
}
