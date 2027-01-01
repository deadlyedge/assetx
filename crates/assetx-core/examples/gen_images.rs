//! Generate test images for the P2 benchmark:
//! `cargo run -p assetx-core --example gen_images -- <dir> <count>`

use std::path::PathBuf;

use image::{Rgb, RgbImage};

fn main() {
    let mut args = std::env::args().skip(1);
    let dir = PathBuf::from(args.next().expect("usage: gen_images <dir> <count>"));
    let count: usize = args
        .next()
        .unwrap_or_else(|| "1000".to_string())
        .parse()
        .expect("count");

    const SIZES: [(u32, u32); 6] = [
        (320, 240),
        (240, 320),
        (400, 300),
        (300, 300),
        (450, 150),
        (150, 450),
    ];

    std::fs::create_dir_all(&dir).unwrap();
    for i in 0..count {
        let (width, height) = SIZES[i % SIZES.len()];
        let seed = (i % 251) as u8;
        let mut img = RgbImage::new(width, height);
        for (x, y, px) in img.enumerate_pixels_mut() {
            *px = Rgb([
                ((x as usize + i) % 256) as u8,
                ((y as usize + i * 7) % 256) as u8,
                seed,
            ]);
        }
        let path = dir
            .join(format!("set{:02}", i % 10))
            .join(format!("img_{i:05}.png"));
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        img.save(&path).unwrap();
    }
    println!("wrote {count} images to {}", dir.display());
}
