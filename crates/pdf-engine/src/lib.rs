//! PDF Beast native engine.
//!
//! * `compress` — lossy image recompression plus lossless structure optimisation.
//! * `decode_image_to_png` — turns TIFF/BMP/GIF/WebP (and anything else the
//!   `image` crate reads) into PNG so the page engine can place it in a PDF.
//!
//! Everything runs on the local CPU. Image work is spread over a rayon pool
//! whose size the caller controls (the app's Eco / Balanced / Performance modes).

use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, ColorType, DynamicImage, ImageFormat};
use lopdf::{Dictionary, Document, Object, ObjectId};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("This PDF is password-protected. Unlock it first, then try again.")]
    Encrypted,
    #[error("This file is not a valid PDF or is damaged: {0}")]
    Invalid(String),
    #[error("Could not write the result: {0}")]
    Write(String),
    #[error("Could not read this image: {0}")]
    Image(String),
    #[error("Unknown compression level \"{0}\".")]
    Level(String),
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
pub struct CompressSettings {
    /// JPEG quality 1..=100 for recompressed images; 0 = lossless only.
    pub quality: u8,
    /// Longest side in pixels after downsampling; 0 keeps the original size.
    pub max_dimension: u32,
    /// Remove the document information dictionary and XMP metadata.
    pub strip_metadata: bool,
}

impl CompressSettings {
    pub fn preset(level: &str, strip_metadata: bool) -> Result<Self, EngineError> {
        let (quality, max_dimension) = match level {
            "low" => (85, 3000),
            "recommended" => (70, 2000),
            "extreme" => (45, 1400),
            "lossless" => (0, 0),
            other => return Err(EngineError::Level(other.to_string())),
        };
        Ok(Self { quality, max_dimension, strip_metadata })
    }
    fn lossy(&self) -> bool {
        self.quality > 0
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CompressReport {
    pub original_size: u64,
    pub final_size: u64,
    pub images_found: usize,
    pub images_recompressed: usize,
    pub kept_original: bool,
    pub duration_ms: u128,
}

struct Candidate {
    id: ObjectId,
    data: Vec<u8>,
}

struct Recompressed {
    id: ObjectId,
    data: Vec<u8>,
    width: u32,
    height: u32,
}

fn name_of(obj: Option<&Object>) -> Option<Vec<u8>> {
    match obj {
        Some(Object::Name(n)) => Some(n.clone()),
        Some(Object::Array(a)) if a.len() == 1 => match &a[0] {
            Object::Name(n) => Some(n.clone()),
            _ => None,
        },
        _ => None,
    }
}

/// Number of colour components of an image's colour space, if it is one we can safely re-encode.
fn safe_components(doc: &Document, dict: &Dictionary) -> Option<u8> {
    let cs = match dict.get(b"ColorSpace") {
        Ok(Object::Reference(id)) => doc.get_object(*id).ok(),
        Ok(o) => Some(o),
        Err(_) => None,
    }?;
    match cs {
        Object::Name(n) if n.as_slice() == b"DeviceRGB" => Some(3),
        Object::Name(n) if n.as_slice() == b"DeviceGray" => Some(1),
        Object::Array(a) if a.len() == 2 && matches!(&a[0], Object::Name(n) if n.as_slice() == b"ICCBased") => {
            let profile = match &a[1] {
                Object::Reference(id) => doc.get_object(*id).ok(),
                o => Some(o),
            };
            match profile {
                Some(Object::Stream(s)) => match s.dict.get(b"N").and_then(Object::as_i64) {
                    Ok(1) => Some(1),
                    Ok(3) => Some(3),
                    _ => None,
                },
                _ => None,
            }
        }
        _ => None,
    }
}

/// Only plain 8-bit RGB/Gray JPEG images without decode tweaks are safe to re-encode.
fn safe_jpeg(doc: &Document, dict: &Dictionary) -> Option<u8> {
    if !matches!(dict.get(b"Subtype"), Ok(Object::Name(n)) if n.as_slice() == b"Image") {
        return None;
    }
    if name_of(dict.get(b"Filter").ok()).as_deref() != Some(b"DCTDecode".as_slice()) {
        return None;
    }
    if dict.has(b"Decode") || dict.has(b"ImageMask") || dict.has(b"Mask") {
        return None;
    }
    if let Ok(bpc) = dict.get(b"BitsPerComponent").and_then(Object::as_i64) {
        if bpc != 8 {
            return None;
        }
    }
    safe_components(doc, dict)
}

fn recompress_one(c: Candidate, components: u8, s: &CompressSettings) -> Option<Recompressed> {
    let img = image::load_from_memory_with_format(&c.data, ImageFormat::Jpeg).ok()?;
    let gray = match img.color() {
        ColorType::L8 => true,
        ColorType::Rgb8 => false,
        _ => return None, // CMYK and others: leave untouched
    };
    // The decoded data must match what the colour space expects.
    if (gray && components != 1) || (!gray && components != 3) {
        return None;
    }
    let (w, h) = (img.width(), img.height());
    let img: DynamicImage = if s.max_dimension > 0 && w.max(h) > s.max_dimension {
        let scale = s.max_dimension as f64 / w.max(h) as f64;
        let nw = ((w as f64 * scale).round() as u32).max(1);
        let nh = ((h as f64 * scale).round() as u32).max(1);
        img.resize_exact(nw, nh, FilterType::Lanczos3)
    } else {
        img
    };
    let mut out = Vec::with_capacity(c.data.len() / 2);
    let enc = JpegEncoder::new_with_quality(&mut out, s.quality.clamp(1, 100));
    let ok = if gray {
        DynamicImage::ImageLuma8(img.to_luma8()).write_with_encoder(enc)
    } else {
        DynamicImage::ImageRgb8(img.to_rgb8()).write_with_encoder(enc)
    };
    ok.ok()?;
    // Keep the original unless we actually saved something meaningful.
    if out.len() as f64 > c.data.len() as f64 * 0.95 {
        return None;
    }
    Some(Recompressed { id: c.id, width: img.width(), height: img.height(), data: out })
}

fn strip_metadata(doc: &mut Document) {
    doc.trailer.remove(b"Info");
    if let Ok(root_id) = doc.trailer.get(b"Root").and_then(Object::as_reference) {
        if let Ok(Object::Dictionary(root)) = doc.get_object_mut(root_id) {
            root.remove(b"Metadata");
        }
    }
}

/// Compress a PDF held in memory. Returns the new bytes and a report.
/// If the result would be larger than the input, the input is returned unchanged.
pub fn compress(input: &[u8], settings: &CompressSettings, threads: usize) -> Result<(Vec<u8>, CompressReport), EngineError> {
    let start = Instant::now();
    let mut doc = Document::load_mem(input).map_err(|e| {
        let m = e.to_string();
        let l = m.to_lowercase();
        if l.contains("encrypt") || l.contains("password") || l.contains("decrypt") {
            EngineError::Encrypted
        } else {
            EngineError::Invalid(m)
        }
    })?;
    if doc.is_encrypted() || doc.trailer.has(b"Encrypt") {
        return Err(EngineError::Encrypted);
    }

    let candidates: Vec<(Candidate, u8)> = doc
        .objects
        .iter()
        .filter_map(|(id, obj)| match obj {
            Object::Stream(s) => safe_jpeg(&doc, &s.dict).map(|n| (Candidate { id: *id, data: s.content.clone() }, n)),
            _ => None,
        })
        .collect();
    let images_found = candidates.len();

    let mut recompressed = Vec::new();
    if settings.lossy() && !candidates.is_empty() {
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(threads.max(1))
            .thread_name(|i| format!("pdfbeast-img-{i}"))
            .build()
            .map_err(|e| EngineError::Invalid(e.to_string()))?;
        recompressed = pool.install(|| {
            candidates
                .into_par_iter()
                .filter_map(|(c, n)| recompress_one(c, n, settings))
                .collect::<Vec<_>>()
        });
    }
    let images_recompressed = recompressed.len();
    for r in recompressed {
        if let Ok(Object::Stream(stream)) = doc.get_object_mut(r.id) {
            stream.set_content(r.data);
            stream.dict.set("Width", Object::Integer(r.width as i64));
            stream.dict.set("Height", Object::Integer(r.height as i64));
            stream.dict.set("BitsPerComponent", Object::Integer(8));
            stream.dict.set("Filter", Object::Name(b"DCTDecode".to_vec()));
            stream.dict.remove(b"DecodeParms");
            stream.allows_compression = false; // never Flate a JPEG
        }
    }

    if settings.strip_metadata {
        strip_metadata(&mut doc);
    }
    doc.delete_zero_length_streams();
    doc.prune_objects();
    doc.compress();
    if doc.version.as_str() < "1.5" {
        doc.version = "1.5".to_string();
    }
    let mut out = Vec::with_capacity(input.len());
    doc.save_modern(&mut out).map_err(|e| EngineError::Write(e.to_string()))?;

    // Never hand back a bigger file, and verify what we produced parses.
    let kept_original = out.len() >= input.len() || Document::load_mem(&out).is_err();
    let final_bytes = if kept_original { input.to_vec() } else { out };
    let report = CompressReport {
        original_size: input.len() as u64,
        final_size: final_bytes.len() as u64,
        images_found,
        images_recompressed: if kept_original { 0 } else { images_recompressed },
        kept_original,
        duration_ms: start.elapsed().as_millis(),
    };
    Ok((final_bytes, report))
}

/// Decode any supported raster image and return PNG bytes.
pub fn decode_image_to_png(input: &[u8]) -> Result<Vec<u8>, EngineError> {
    let img = image::load_from_memory(input).map_err(|e| EngineError::Image(e.to_string()))?;
    let img = match img.color() {
        ColorType::L8 | ColorType::La8 | ColorType::Rgb8 | ColorType::Rgba8 => img,
        c if c.has_alpha() => DynamicImage::ImageRgba8(img.to_rgba8()),
        _ => DynamicImage::ImageRgb8(img.to_rgb8()),
    };
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png).map_err(|e| EngineError::Image(e.to_string()))?;
    Ok(out.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::{dictionary, Stream};

    /// Build a one-page PDF that shows a noisy `w`x`h` JPEG at quality 95.
    fn pdf_with_jpeg(w: u32, h: u32, title: bool) -> Vec<u8> {
        let mut img = image::RgbImage::new(w, h);
        for (x, y, p) in img.enumerate_pixels_mut() {
            let n = ((x.wrapping_mul(7919)).wrapping_add(y.wrapping_mul(104729)) ^ (x.wrapping_mul(y))) % 255;
            *p = image::Rgb([(x % 255) as u8, (y % 255) as u8, n as u8]);
        }
        let mut jpeg = Vec::new();
        DynamicImage::ImageRgb8(img).write_with_encoder(JpegEncoder::new_with_quality(&mut jpeg, 95)).unwrap();

        let mut doc = Document::with_version("1.4");
        let pages_id = doc.new_object_id();
        let img_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject", "Subtype" => "Image", "Width" => w as i64, "Height" => h as i64,
                "ColorSpace" => "DeviceRGB", "BitsPerComponent" => 8, "Filter" => "DCTDecode",
            },
            jpeg,
        ));
        let content = doc.add_object(Stream::new(dictionary! {}, b"q 500 0 0 500 50 150 cm /Im0 Do Q".to_vec()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page", "Parent" => pages_id, "Contents" => content,
            "Resources" => dictionary! { "XObject" => dictionary! { "Im0" => img_id } },
        });
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages", "Kids" => vec![page_id.into()], "Count" => 1,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            }),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog);
        if title {
            let info = doc.add_object(dictionary! { "Title" => Object::string_literal("Secret title") });
            doc.trailer.set("Info", info);
        }
        let mut out = Vec::new();
        doc.save_to(&mut out).unwrap();
        out
    }

    fn image_stream(doc: &Document) -> &lopdf::Stream {
        doc.objects
            .values()
            .find_map(|o| match o {
                Object::Stream(s) if s.dict.has(b"Width") => Some(s),
                _ => None,
            })
            .expect("image stream")
    }

    #[test]
    fn recommended_shrinks_large_images_and_output_is_valid() {
        let input = pdf_with_jpeg(2600, 1800, false);
        let s = CompressSettings::preset("recommended", false).unwrap();
        let (out, rep) = compress(&input, &s, 2).unwrap();
        assert_eq!(rep.images_found, 1);
        assert_eq!(rep.images_recompressed, 1);
        assert!(!rep.kept_original);
        assert!(rep.final_size < rep.original_size, "{rep:?}");
        let doc = Document::load_mem(&out).unwrap();
        assert_eq!(doc.get_pages().len(), 1);
        let img = image_stream(&doc);
        assert_eq!(img.dict.get(b"Width").unwrap().as_i64().unwrap(), 2000);
        assert_eq!(img.dict.get(b"Height").unwrap().as_i64().unwrap(), 1385);
        let decoded = image::load_from_memory_with_format(&img.content, ImageFormat::Jpeg).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (2000, 1385));
    }

    #[test]
    fn extreme_is_smaller_than_low() {
        let input = pdf_with_jpeg(1600, 1600, false);
        let low = compress(&input, &CompressSettings::preset("low", false).unwrap(), 1).unwrap().1;
        let ext = compress(&input, &CompressSettings::preset("extreme", false).unwrap(), 4).unwrap().1;
        assert!(ext.final_size < low.final_size, "low {low:?} extreme {ext:?}");
    }

    #[test]
    fn lossless_never_touches_images_and_never_grows() {
        let input = pdf_with_jpeg(300, 300, false);
        let (out, rep) = compress(&input, &CompressSettings::preset("lossless", false).unwrap(), 1).unwrap();
        assert_eq!(rep.images_recompressed, 0);
        assert!(out.len() <= input.len());
    }

    #[test]
    fn strips_metadata() {
        let input = pdf_with_jpeg(1200, 1200, true);
        let (out, rep) = compress(&input, &CompressSettings::preset("recommended", true).unwrap(), 1).unwrap();
        assert!(!rep.kept_original);
        let doc = Document::load_mem(&out).unwrap();
        assert!(doc.trailer.get(b"Info").is_err());
    }

    #[test]
    fn rejects_garbage_and_unknown_levels() {
        assert!(matches!(
            compress(b"hello", &CompressSettings::preset("low", false).unwrap(), 1),
            Err(EngineError::Invalid(_))
        ));
        assert!(CompressSettings::preset("ultra", false).is_err());
    }

    #[test]
    fn decodes_bmp_tiff_gif_to_png() {
        let img = DynamicImage::ImageRgb8(image::RgbImage::from_pixel(3, 2, image::Rgb([10, 20, 30])));
        for fmt in [ImageFormat::Bmp, ImageFormat::Tiff, ImageFormat::Gif] {
            let mut buf = std::io::Cursor::new(Vec::new());
            img.write_to(&mut buf, fmt).unwrap();
            let png = decode_image_to_png(buf.get_ref()).unwrap();
            let back = image::load_from_memory_with_format(&png, ImageFormat::Png).unwrap();
            assert_eq!((back.width(), back.height()), (3, 2), "{fmt:?}");
        }
        assert!(decode_image_to_png(b"nope").is_err());
    }
}
