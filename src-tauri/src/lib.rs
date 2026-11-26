//! PDF Beast desktop backend. All work is local: no network calls anywhere in this crate.

use pdf_engine::{CompressReport, CompressSettings};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};

fn header_path(request: &Request<'_>) -> Result<PathBuf, String> {
    let raw = request
        .headers()
        .get("x-path")
        .ok_or("missing x-path header")?
        .to_str()
        .map_err(|e| e.to_string())?;
    let decoded = urlencoding::decode(raw).map_err(|e| e.to_string())?;
    validate_path(Path::new(decoded.as_ref()))
}

/// Paths come from native dialogs or drag-and-drop; we still require absolute
/// paths and refuse `..` components so nothing can be smuggled through.
fn validate_path(p: &Path) -> Result<PathBuf, String> {
    if !p.is_absolute() {
        return Err(format!("Expected a full file path, got \"{}\".", p.display()));
    }
    if p.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("File paths may not contain \"..\".".into());
    }
    Ok(p.to_path_buf())
}

fn io_err(action: &str, p: &Path, e: std::io::Error) -> String {
    let why = match e.kind() {
        std::io::ErrorKind::NotFound => "the file or folder doesn't exist".to_string(),
        std::io::ErrorKind::PermissionDenied => "permission was denied".to_string(),
        _ => e.to_string(),
    };
    format!("Couldn't {action} \"{}\": {why}.", p.display())
}

#[tauri::command]
async fn read_file(path: String) -> Result<Response, String> {
    let p = validate_path(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || std::fs::read(&p).map_err(|e| io_err("open", &p, e)))
        .await
        .map_err(|e| e.to_string())?
        .map(Response::new)
}

/// Write bytes sent as a raw IPC body. Writes to a temp file next to the target,
/// then renames, so a crash never leaves a half-written PDF behind.
#[tauri::command]
async fn write_file(request: Request<'_>) -> Result<(), String> {
    let path = header_path(&request)?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || atomic_write(&path, &data))
        .await
        .map_err(|e| e.to_string())?
}

fn atomic_write(path: &Path, data: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("invalid output path")?;
    let name = path.file_name().ok_or("invalid output path")?.to_string_lossy().to_string();
    let tmp = dir.join(format!(".{name}.pdfbeast-tmp"));
    std::fs::write(&tmp, data).map_err(|e| io_err("save", path, e))?;
    if let Err(e) = std::fs::rename(&tmp, path) {
        // Some Windows setups refuse to rename over an existing file; retry once.
        let _ = std::fs::remove_file(path);
        if std::fs::rename(&tmp, path).is_err() {
            let _ = std::fs::remove_file(&tmp);
            return Err(io_err("save", path, e));
        }
    }
    Ok(())
}

#[derive(Serialize)]
struct FileInfo {
    exists: bool,
    size: u64,
    is_dir: bool,
}

#[tauri::command]
fn file_info(path: String) -> Result<FileInfo, String> {
    let p = validate_path(Path::new(&path))?;
    Ok(match std::fs::metadata(&p) {
        Ok(m) => FileInfo { exists: true, size: m.len(), is_dir: m.is_dir() },
        Err(_) => FileInfo { exists: false, size: 0, is_dir: false },
    })
}

#[tauri::command]
fn make_dir(path: String) -> Result<(), String> {
    let p = validate_path(Path::new(&path))?;
    std::fs::create_dir_all(&p).map_err(|e| io_err("create folder", &p, e))
}

#[derive(Serialize)]
struct SystemInfo {
    cpus: usize,
    os: &'static str,
    arch: &'static str,
    version: &'static str,
}

#[tauri::command]
fn system_info() -> SystemInfo {
    SystemInfo {
        cpus: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
async fn compress_pdf(
    input: String,
    output: String,
    level: String,
    quality: Option<u8>,
    max_dimension: Option<u32>,
    strip_metadata: bool,
    threads: usize,
) -> Result<CompressReport, String> {
    let input = validate_path(Path::new(&input))?;
    let output = validate_path(Path::new(&output))?;
    if input == output {
        return Err("Choose a different output file. PDF Beast never overwrites the original.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&input).map_err(|e| io_err("open", &input, e))?;
        let settings = if level == "custom" {
            CompressSettings {
                quality: quality.unwrap_or(70).clamp(1, 100),
                max_dimension: max_dimension.unwrap_or(0),
                strip_metadata,
            }
        } else {
            CompressSettings::preset(&level, strip_metadata).map_err(|e| e.to_string())?
        };
        let (out, report) = pdf_engine::compress(&bytes, &settings, threads).map_err(|e| e.to_string())?;
        atomic_write(&output, &out)?;
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Decode TIFF / BMP / GIF / WebP into PNG for the images-to-PDF tool.
#[tauri::command]
async fn image_to_png(path: String) -> Result<Response, String> {
    let p = validate_path(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&p).map_err(|e| io_err("open", &p, e))?;
        pdf_engine::decode_image_to_png(&bytes).map_err(|e| format!("{}: {e}", p.display()))
    })
    .await
    .map_err(|e| e.to_string())?
    .map(Response::new)
}

/// Files passed on the command line (e.g. "Open with PDF Beast").
#[tauri::command]
fn launch_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| a.to_lowercase().ends_with(".pdf"))
        .filter_map(|a| std::fs::canonicalize(&a).ok())
        .map(|p| {
            let s = p.to_string_lossy().to_string();
            // canonicalize on Windows yields \\?\C:\..., which dialogs and users don't expect
            s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
        })
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            file_info,
            make_dir,
            system_info,
            compress_pdf,
            image_to_png,
            launch_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running PDF Beast");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_relative_and_parent_paths() {
        assert!(validate_path(Path::new("relative.pdf")).is_err());
        #[cfg(unix)]
        assert!(validate_path(Path::new("/tmp/../etc/passwd")).is_err());
        #[cfg(unix)]
        assert!(validate_path(Path::new("/tmp/ঢাকা ফাইল.pdf")).is_ok());
    }

    #[test]
    fn atomic_write_handles_unicode_and_overwrite() {
        let dir = std::env::temp_dir().join("pdfbeast-test-বাংলা");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("নমুনা file.pdf");
        atomic_write(&f, b"one").unwrap();
        atomic_write(&f, b"two").unwrap();
        assert_eq!(std::fs::read(&f).unwrap(), b"two");
        assert!(!dir.join(".নমুনা file.pdf.pdfbeast-tmp").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
