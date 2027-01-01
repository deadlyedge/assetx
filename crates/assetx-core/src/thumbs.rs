//! Thumbnails and image dimensions (whitepaper v0.6, sections 6 and 10.4).
//!
//! Thumbnails live at `thumbs/<hash prefix>/<content_hash>_<size>.webp` under the
//! application data directory. Dims come from the image header so the waterfall can
//! be laid out before any thumbnail is decoded.

use std::fs;
use std::path::{Path, PathBuf};

/// Max edge of a generated thumbnail, in pixels.
pub const THUMB_SIZE: u32 = 400;

/// WebP quality used for thumbnails.
pub const THUMB_QUALITY: f32 = 80.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Dims {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug)]
pub enum ThumbError {
    Io(std::io::Error),
    Image(image::ImageError),
    Encode(String),
}

impl From<std::io::Error> for ThumbError {
    fn from(e: std::io::Error) -> Self {
        ThumbError::Io(e)
    }
}

impl From<image::ImageError> for ThumbError {
    fn from(e: image::ImageError) -> Self {
        ThumbError::Image(e)
    }
}

impl std::fmt::Display for ThumbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ThumbError::Io(e) => write!(f, "io error: {e}"),
            ThumbError::Image(e) => write!(f, "image error: {e}"),
            ThumbError::Encode(e) => write!(f, "webp encode error: {e}"),
        }
    }
}

impl std::error::Error for ThumbError {}

/// `thumbs/<hash prefix>/<content_hash>_<size>.webp`
pub fn thumb_path(data_dir: &Path, content_hash: &str, size: u32) -> PathBuf {
    let hex = content_hash.strip_prefix("blake3:").unwrap_or(content_hash);
    let prefix = hex.get(..2).unwrap_or(hex);
    data_dir
        .join("thumbs")
        .join(prefix)
        .join(format!("{hex}_{size}.webp"))
}

/// Image dimensions read from the header (pixels are not decoded).
pub fn read_dims(src: &Path) -> Result<Dims, ThumbError> {
    let reader = image::ImageReader::open(src)?.with_guessed_format()?;
    let (width, height) = reader.into_dimensions()?;
    Ok(Dims { width, height })
}

/// Ensure the thumbnail exists and return the dimensions of the source image.
///
/// Writes through a temp file + rename so a crash cannot leave a half-written thumbnail.
pub fn ensure_thumb(
    src: &Path,
    content_hash: &str,
    data_dir: &Path,
    size: u32,
) -> Result<Dims, ThumbError> {
    let dims = read_dims(src)?;
    let dest = thumb_path(data_dir, content_hash, size);
    if dest.exists() {
        return Ok(dims);
    }

    let img = image::ImageReader::open(src)?.with_guessed_format()?.decode()?;
    let scaled = img.thumbnail(size, size);
    let encoder =
        webp::Encoder::from_image(&scaled).map_err(|e| ThumbError::Encode(e.to_string()))?;
    let bytes = encoder.encode(THUMB_QUALITY);

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dest.with_extension("webp.tmp");
    fs::write(&tmp, &*bytes)?;
    fs::rename(&tmp, &dest)?;
    Ok(dims)
}
