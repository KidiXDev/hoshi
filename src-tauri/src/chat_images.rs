use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};

const MAX_IMAGE_BYTES: usize = 32 * 1024 * 1024;

fn images_dir(app_handle: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join("chat_images"))
}

fn content_type(id: &str) -> Option<&'static str> {
    let (hash, extension) = id.split_once('.')?;
    if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    match extension {
        "png" => Some("image/png"),
        "jpg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn image_id(bytes: &[u8]) -> Result<String, String> {
    let extension = match image::guess_format(bytes).map_err(|_| "Unsupported image format.")? {
        image::ImageFormat::Png => "png",
        image::ImageFormat::Jpeg => "jpg",
        image::ImageFormat::WebP => "webp",
        image::ImageFormat::Gif => "gif",
        _ => return Err("Only PNG, JPEG, WebP and GIF images are supported.".into()),
    };
    Ok(format!(
        "{}.{extension}",
        hex::encode(Sha256::digest(bytes))
    ))
}

#[tauri::command]
pub fn chat_image_save(app_handle: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw image bytes.".into());
    };
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("Image is too large.".into());
    }
    let id = image_id(bytes)?;
    let dir = images_dir(&app_handle)?;
    let path = dir.join(&id);
    if !path.is_file() {
        fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
        crate::app_data::write_atomic(&path, &crate::app_data::protect(bytes)?)?;
    }
    Ok(id)
}

#[tauri::command(async)]
pub fn chat_image_prune(app_handle: AppHandle, keep: Vec<String>) -> Result<(), String> {
    let keep: HashSet<String> = keep.into_iter().collect();
    let Ok(entries) = fs::read_dir(images_dir(&app_handle)?) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !keep.contains(&name) {
            let _ = fs::remove_file(entry.path());
        }
    }
    Ok(())
}

pub fn media(app_handle: &AppHandle, id: &str) -> Option<(Vec<u8>, String)> {
    let content_type = content_type(id)?;
    let sealed = fs::read(images_dir(app_handle).ok()?.join(id)).ok()?;
    let bytes = crate::app_data::unprotect(&sealed).ok()?;
    Some((bytes, content_type.to_string()))
}

#[cfg(test)]
mod tests {
    use super::{content_type, image_id};

    #[test]
    fn ids_are_content_hashes_with_a_sniffed_extension() {
        let mut png = Vec::new();
        image::RgbImage::new(2, 2)
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();
        let id = image_id(&png).unwrap();
        assert!(id.ends_with(".png"));
        assert_eq!(id, image_id(&png).unwrap());
        assert_eq!(content_type(&id), Some("image/png"));
        assert!(image_id(b"not an image").is_err());
    }

    #[test]
    fn rejects_ids_that_could_escape_the_folder() {
        assert_eq!(content_type("../secret.png"), None);
        assert_eq!(content_type(&format!("{}.exe", "a".repeat(64))), None);
        assert_eq!(content_type(&format!("{}/x.png", "a".repeat(63))), None);
    }
}
