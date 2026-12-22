use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter, State};

use crate::comfy_paths::{base_directory, clean_path, directory_argument, output_directory};

const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif"];
const MAX_PNG_CHUNK_SIZE: u32 = 32 * 1024 * 1024;
const WORKFLOW_KEYWORD: &[u8] = b"workflow\0";
const THUMBNAIL_PREFIX: &str = "v5-";
const THUMBNAIL_EXTENSION: &str = ".bin";
const MAX_CONCURRENT_THUMBNAILS: usize = 4;

fn stable_id(path: &Path, modified_ms: u64) -> String {
    let mut hasher = Sha256::new();
    hasher.update(path.to_string_lossy().as_bytes());
    hasher.update(modified_ms.to_le_bytes());
    hex::encode(hasher.finalize())[..20].to_owned()
}

fn modified_ms(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

fn remove_legacy_cache_files(directory: &Path) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if (name.starts_with("v3-") && name.ends_with(".jpg"))
            || (name.starts_with("index-") && name.ends_with(".json"))
        {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputImage {
    local_id: String,
    path: String,
    filename: String,
    subfolder: String,
    extension: String,
    file_size: u64,
    modified_ms: u64,
    prompt: String,
    model: String,
}

type CachedIndex = (PathBuf, Arc<Vec<OutputImage>>);

#[derive(Clone)]
pub struct GalleryFiles {
    files: Arc<RwLock<HashMap<String, PathBuf>>>,
    history_files: Arc<RwLock<HashMap<String, PathBuf>>>,
    index: Arc<RwLock<Option<CachedIndex>>>,
    thumbnails_in_flight: Arc<(Mutex<HashSet<String>>, Condvar)>,
    thumbnail_dir: Arc<RwLock<PathBuf>>,
}

impl Default for GalleryFiles {
    fn default() -> Self {
        Self {
            files: Arc::default(),
            history_files: Arc::default(),
            index: Arc::default(),
            thumbnails_in_flight: Arc::new((Mutex::new(HashSet::new()), Condvar::new())),
            thumbnail_dir: Arc::new(RwLock::new(
                std::env::temp_dir().join("koharu-thumbnails"),
            )),
        }
    }
}

impl GalleryFiles {
    pub fn set_cache_dir(&self, path: PathBuf) -> Result<(), String> {
        fs::create_dir_all(&path).map_err(|error| error.to_string())?;
        if let Some(legacy) = path.parent().map(Path::to_path_buf) {
            std::thread::spawn(move || remove_legacy_cache_files(&legacy));
        }
        *self
            .thumbnail_dir
            .write()
            .map_err(|_| "Image gallery cache lock is unavailable")? = path;
        Ok(())
    }

    fn cache_dir(&self) -> Option<PathBuf> {
        self.thumbnail_dir.read().ok().map(|path| path.clone())
    }

    fn thumbnail_path(&self, id: &str) -> Option<PathBuf> {
        Some(
            self.cache_dir()?
                .join(format!("{THUMBNAIL_PREFIX}{id}{THUMBNAIL_EXTENSION}")),
        )
    }

    fn path_for(&self, id: &str) -> Option<PathBuf> {
        self.files
            .read()
            .ok()?
            .get(id)
            .cloned()
            .or_else(|| self.history_files.read().ok()?.get(id).cloned())
    }

    pub fn local_image_path(&self, url: &str) -> Option<PathBuf> {
        let parsed = reqwest::Url::parse(url).ok()?;
        if parsed.scheme() != "koharu-image"
            && parsed.host_str() != Some("koharu-image.localhost")
        {
            return None;
        }
        let id = parsed.path_segments()?.nth(1)?.to_owned();
        self.path_for(&id)
    }

    pub fn read(&self, id: &str, thumbnail: bool) -> Option<(Vec<u8>, &'static str)> {
        let path = self.path_for(id)?;
        if thumbnail {
            let cached = self.thumbnail_path(id)?;
            fs::create_dir_all(cached.parent()?).ok()?;
            if let Some(bytes) = read_sealed_thumbnail(&cached) {
                return Some((bytes, "image/jpeg"));
            }

            let (lock, ready) = &*self.thumbnails_in_flight;
            let mut in_flight = lock.lock().ok()?;
            if !in_flight.insert(id.to_owned()) {
                in_flight = ready
                    .wait_while(in_flight, |items| items.contains(id))
                    .ok()?;
                drop(in_flight);
                return read_sealed_thumbnail(&cached).map(|bytes| (bytes, "image/jpeg"));
            }
            drop(in_flight);

            let result = (|| {
                let bytes = encode_jpeg_thumbnail(&path, 400, 82)?;
                write_sealed_thumbnail(&cached, &bytes)?;
                Some((bytes, "image/jpeg"))
            })();

            if let Ok(mut items) = lock.lock() {
                items.remove(id);
                ready.notify_all();
            }
            return result;
        }
        let content_type = match path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_lowercase()
            .as_str()
        {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            _ => return None,
        };
        fs::read(path).ok().map(|bytes| (bytes, content_type))
    }

    fn thumbnail_exists(&self, id: &str) -> bool {
        self.thumbnail_path(id).is_some_and(|path| path.is_file())
    }

    fn prune_cache(&self, current_index: &Path, output_root: &Path, images: &[OutputImage]) {
        let Some(cache_dir) = self.cache_dir() else {
            return;
        };
        let Ok(entries) = fs::read_dir(&cache_dir) else {
            return;
        };
        let paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
        let mut referenced: HashSet<String> =
            images.iter().map(|image| image.local_id.clone()).collect();
        for path in &paths {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            if !name.starts_with("index-") || !name.ends_with(".json") || path == current_index {
                continue;
            }
            match fs::read(path)
                .ok()
                .and_then(|raw| serde_json::from_slice::<GalleryIndex>(&raw).ok())
            {
                Some(index) if Path::new(&index.output_root) != output_root => {
                    referenced.extend(index.images.into_iter().map(|image| image.local_id));
                }
                _ => {
                    let _ = fs::remove_file(path);
                }
            }
        }
        for path in paths {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            let keep = name
                .strip_prefix(THUMBNAIL_PREFIX)
                .and_then(|rest| rest.strip_suffix(THUMBNAIL_EXTENSION))
                .is_some_and(|id| referenced.contains(id));
            if (name.ends_with(".jpg") || name.ends_with(THUMBNAIL_EXTENSION)) && !keep {
                let _ = fs::remove_file(path);
            }
        }
    }

    fn stats(&self) -> GalleryCacheStats {
        let mut stats = GalleryCacheStats::default();
        let entries = self.cache_dir().and_then(|dir| fs::read_dir(dir).ok());
        for entry in entries.into_iter().flatten().flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with(THUMBNAIL_PREFIX) && name.ends_with(THUMBNAIL_EXTENSION) {
                stats.thumbnails += 1;
            }
            stats.total_size_bytes += entry.metadata().map(|meta| meta.len()).unwrap_or(0);
        }
        stats
    }

    fn clear(&self) -> Result<(), String> {
        let cache_dir = self
            .cache_dir()
            .ok_or("Image gallery cache lock is unavailable")?;
        if cache_dir.is_dir() {
            fs::remove_dir_all(&cache_dir).map_err(|error| error.to_string())?;
        }
        fs::create_dir_all(&cache_dir).map_err(|error| error.to_string())?;
        self.files
            .write()
            .map_err(|_| "Image gallery lock is unavailable")?
            .clear();
        *self
            .index
            .write()
            .map_err(|_| "Image gallery index is unavailable")? = None;
        Ok(())
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryCacheStats {
    thumbnails: usize,
    total_size_bytes: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GalleryIndex {
    output_root: String,
    images: Vec<OutputImage>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GalleryIndexRef<'a> {
    output_root: String,
    images: &'a [OutputImage],
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GalleryIndexProgress {
    stage: &'static str,
    processed: usize,
    total: usize,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageMetadata {
    width: u32,
    height: u32,
    prompt: String,
    negative_prompt: String,
    model: String,
    sampler: String,
    scheduler: String,
    seed: String,
    steps: String,
    cfg: String,
    raw_prompt: String,
    raw_workflow: String,
}

#[derive(Deserialize)]
pub struct HistoryImage {
    id: String,
    filename: String,
    subfolder: String,
    #[serde(rename = "type")]
    image_type: String,
}

#[tauri::command]
pub async fn resolve_history_images(
    working_dir: String,
    args: Vec<String>,
    images: Vec<HistoryImage>,
    gallery_files: State<'_, GalleryFiles>,
) -> Result<HashMap<String, String>, String> {
    let gallery_files = gallery_files.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let work = PathBuf::from(clean_path(&working_dir));
        if work.as_os_str().is_empty() {
            return Ok(HashMap::new());
        }
        let base = base_directory(&working_dir, &args)?;
        let output = output_directory(&working_dir, &args)?;
        let mut resolved = HashMap::new();
        let mut files = gallery_files
            .history_files
            .write()
            .map_err(|_| "Image history lock is unavailable")?;
        for image in images {
            let root = match image.image_type.as_str() {
                "output" => output.clone(),
                "input" => directory_argument(&args, "--input-directory", &work)
                    .unwrap_or_else(|| base.join("input")),
                "temp" => directory_argument(&args, "--temp-directory", &work)
                    .map(|path| path.join("temp"))
                    .unwrap_or_else(|| base.join("temp")),
                _ => continue,
            };
            let Some(path) = history_image_path(&root, &image.subfolder, &image.filename) else {
                continue;
            };
            let modified = fs::metadata(&path)
                .map(|meta| modified_ms(&meta))
                .unwrap_or_default();
            let local_id = format!("history-{}", stable_id(&path, modified));
            files.insert(local_id.clone(), path);
            resolved.insert(image.id, local_id);
        }
        Ok(resolved)
    })
    .await
    .map_err(|error| error.to_string())?
}

static ENCODE_SLOTS: (Mutex<usize>, Condvar) =
    (Mutex::new(MAX_CONCURRENT_THUMBNAILS), Condvar::new());

fn with_encode_slot<T>(encode: impl FnOnce() -> Option<T>) -> Option<T> {
    let (slots, ready) = &ENCODE_SLOTS;
    let mut free = ready.wait_while(slots.lock().ok()?, |free| *free == 0).ok()?;
    *free -= 1;
    drop(free);
    let result = encode();
    if let Ok(mut free) = slots.lock() {
        *free += 1;
        ready.notify_one();
    }
    result
}

/// Decodes an image and re-encodes a bounded JPEG thumbnail (shared by the
/// gallery and model-preview URI schemes).
pub(crate) fn encode_jpeg_thumbnail(path: &Path, max: u32, quality: u8) -> Option<Vec<u8>> {
    with_encode_slot(|| encode_jpeg(path, max, quality))
}

/// `None` when the image already fits in `max` or cannot be decoded.
pub(crate) fn shrink_to_jpeg(bytes: &[u8], max: u32, quality: u8) -> Option<Vec<u8>> {
    let reader = || {
        image::ImageReader::new(std::io::Cursor::new(bytes))
            .with_guessed_format()
            .ok()
    };
    let (width, height) = reader()?.into_dimensions().ok()?;
    if width.max(height) <= max {
        return None;
    }
    with_encode_slot(|| encode_decoded(reader()?.decode().ok()?, max, quality))
}

fn encode_jpeg(path: &Path, max: u32, quality: u8) -> Option<Vec<u8>> {
    // Sniff the real format: preview files written by other tools are often
    // JPEG bytes saved as `.png`. Flatten to RGB since JPEG has no alpha.
    let decoded = image::ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .decode()
        .ok()?;
    encode_decoded(decoded, max, quality)
}

fn encode_decoded(decoded: image::DynamicImage, max: u32, quality: u8) -> Option<Vec<u8>> {
    let thumbnail = decoded.thumbnail(max, max).to_rgb8();
    let mut bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, quality)
        .encode_image(&thumbnail)
        .ok()?;
    Some(bytes)
}

// Sealed thumbnail cache files
pub(crate) fn read_sealed_thumbnail(path: &Path) -> Option<Vec<u8>> {
    crate::app_data::unprotect(&fs::read(path).ok()?).ok()
}

pub(crate) fn write_sealed_thumbnail(path: &Path, bytes: &[u8]) -> Option<()> {
    fs::write(path, crate::app_data::protect(bytes).ok()?).ok()
}

fn history_image_path(root: &Path, subfolder: &str, filename: &str) -> Option<PathBuf> {
    if filename.contains(['/', '\\', ':']) || filename.is_empty() {
        return None;
    }
    let root = root.canonicalize().ok()?;
    let path = root.join(subfolder).join(filename).canonicalize().ok()?;
    let extension = path.extension()?.to_str()?.to_lowercase();
    (path.starts_with(&root) && path.is_file() && IMAGE_EXTENSIONS.contains(&extension.as_str()))
        .then_some(path)
}

fn index_path(output_root: &Path, gallery_files: &GalleryFiles) -> Option<PathBuf> {
    Some(
        gallery_files
            .cache_dir()?
            .join(format!("index-{}.json", stable_id(output_root, 0))),
    )
}

fn load_disk_index(
    output_root: &Path,
    gallery_files: &GalleryFiles,
) -> Option<Arc<Vec<OutputImage>>> {
    let raw = fs::read(index_path(output_root, gallery_files)?).ok()?;
    let mut index: GalleryIndex = serde_json::from_slice(&raw).ok()?;
    if Path::new(&index.output_root) != output_root {
        return None;
    }
    let mut allowed_files = HashMap::new();
    index.images.retain_mut(|image| {
        if Path::new(&image.filename)
            .file_name()
            .and_then(|name| name.to_str())
            != Some(image.filename.as_str())
            || image
                .subfolder
                .split('/')
                .any(|part| part == "." || part == ".." || part.contains(['\\', ':']))
        {
            return false;
        }
        let path = image
            .subfolder
            .split('/')
            .filter(|part| !part.is_empty())
            .fold(output_root.to_path_buf(), |path, part| path.join(part))
            .join(&image.filename);
        image.path = path.to_string_lossy().into_owned();
        allowed_files.insert(image.local_id.clone(), path);
        true
    });
    let images = Arc::new(index.images);
    *gallery_files.files.write().ok()? = allowed_files;
    *gallery_files.index.write().ok()? = Some((output_root.to_path_buf(), images.clone()));
    Some(images)
}

fn collect_images(
    dir: &Path,
    output_root: &Path,
    images: &mut Vec<OutputImage>,
    allowed_files: &mut HashMap<String, PathBuf>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            collect_images(&path, output_root, images, allowed_files);
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_lowercase();
        if !IMAGE_EXTENSIONS.contains(&extension.as_str()) {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let modified_ms = modified_ms(&metadata);
        let subfolder = path
            .parent()
            .and_then(|parent| parent.strip_prefix(output_root).ok())
            .map(|relative| relative.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let local_id = stable_id(&path, modified_ms);
        allowed_files.insert(local_id.clone(), path.clone());
        images.push(OutputImage {
            local_id,
            filename: entry.file_name().to_string_lossy().into_owned(),
            path: path.to_string_lossy().into_owned(),
            subfolder,
            extension,
            file_size: metadata.len(),
            modified_ms,
            prompt: String::new(),
            model: String::new(),
        });
    }
}

fn cached_index(output_root: &Path, gallery_files: &GalleryFiles) -> Option<Arc<Vec<OutputImage>>> {
    let index = gallery_files.index.read().ok()?;
    let (cached_root, images) = index.as_ref()?;
    (cached_root == output_root).then(|| images.clone())
}

fn list_output_images_blocking(
    output_root: PathBuf,
    gallery_files: &GalleryFiles,
) -> Result<Arc<Vec<OutputImage>>, String> {
    if !output_root.is_dir() {
        return Ok(Arc::default());
    }
    if let Some(images) = cached_index(&output_root, gallery_files)
        .or_else(|| load_disk_index(&output_root, gallery_files))
    {
        return Ok(images);
    }
    scan_output_images(output_root, gallery_files)
}

async fn with_output_root<T: Send + 'static>(
    working_dir: String,
    args: Vec<String>,
    gallery_files: GalleryFiles,
    task: impl FnOnce(PathBuf, GalleryFiles) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        task(output_directory(&working_dir, &args)?, gallery_files)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn list_output_images(
    working_dir: String,
    args: Vec<String>,
    gallery_files: State<'_, GalleryFiles>,
) -> Result<Arc<Vec<OutputImage>>, String> {
    with_output_root(working_dir, args, gallery_files.inner().clone(), |root, files| {
        list_output_images_blocking(root, &files)
    })
    .await
}

fn scan_output_images(
    output_root: PathBuf,
    gallery_files: &GalleryFiles,
) -> Result<Arc<Vec<OutputImage>>, String> {
    let mut images = Vec::new();
    let mut allowed_files = HashMap::new();
    collect_images(&output_root, &output_root, &mut images, &mut allowed_files);
    let previous = cached_index(&output_root, gallery_files)
        .or_else(|| load_disk_index(&output_root, gallery_files));
    let known: HashMap<&str, &OutputImage> = previous
        .iter()
        .flat_map(|images| images.iter())
        .map(|image| (image.local_id.as_str(), image))
        .collect();
    let mut unknown = Vec::new();
    for image in &mut images {
        match known.get(image.local_id.as_str()) {
            Some(cached) => {
                image.prompt.clone_from(&cached.prompt);
                image.model.clone_from(&cached.model);
            }
            None if image.extension == "png" => unknown.push(image),
            None => {}
        }
    }
    unknown.into_par_iter().for_each(|image| {
        let mut metadata = ImageMetadata::default();
        if read_png_text(Path::new(&image.path), &mut metadata, true).is_ok() {
            image.prompt = metadata.prompt;
            image.model = metadata.model;
        }
    });
    images.sort_unstable_by(|left, right| {
        right
            .modified_ms
            .cmp(&left.modified_ms)
            .then_with(|| left.path.cmp(&right.path))
    });
    let images = Arc::new(images);
    *gallery_files
        .files
        .write()
        .map_err(|_| "Image gallery lock is unavailable")? = allowed_files;
    *gallery_files
        .index
        .write()
        .map_err(|_| "Image gallery index is unavailable")? =
        Some((output_root.clone(), images.clone()));
    let cache_dir = gallery_files
        .cache_dir()
        .ok_or("Image gallery cache lock is unavailable")?;
    fs::create_dir_all(&cache_dir).map_err(|error| error.to_string())?;
    let disk_index = GalleryIndexRef {
        output_root: output_root.to_string_lossy().into_owned(),
        images: &images,
    };
    let index_file =
        index_path(&output_root, gallery_files).ok_or("Image gallery cache lock is unavailable")?;
    crate::app_data::write_atomic(
        &index_file,
        &serde_json::to_vec(&disk_index).map_err(|error| error.to_string())?,
    )?;
    gallery_files.prune_cache(&index_file, &output_root, &images);
    Ok(images)
}

fn prepare_output_gallery_blocking(
    app_handle: AppHandle,
    output_root: PathBuf,
    gallery_files: GalleryFiles,
) -> Result<Arc<Vec<OutputImage>>, String> {
    if !output_root.is_dir() {
        return Ok(Arc::default());
    }
    app_handle
        .emit(
            "gallery-index-progress",
            GalleryIndexProgress {
                stage: "Scanning output files",
                processed: 0,
                total: 0,
            },
        )
        .ok();
    let images = scan_output_images(output_root, &gallery_files)?;
    let missing: Vec<String> = images
        .iter()
        .filter(|image| !gallery_files.thumbnail_exists(&image.local_id))
        .map(|image| image.local_id.clone())
        .collect();
    let total = missing.len();
    app_handle
        .emit(
            "gallery-index-progress",
            GalleryIndexProgress {
                stage: "Generating thumbnails",
                processed: 0,
                total,
            },
        )
        .ok();

    let completed = Arc::new(AtomicUsize::new(0));
    let last_emit_ms = Arc::new(AtomicU64::new(0));
    let worker_count = std::thread::available_parallelism()
        .map(usize::from)
        .unwrap_or(4)
        .saturating_sub(1)
        .clamp(2, 8);
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(worker_count)
        .thread_name(|index| format!("gallery-index-{index}"))
        .build()
        .map_err(|error| error.to_string())?;
    let files = gallery_files.clone();
    pool.install(|| {
        missing.par_iter().for_each(|id| {
            let _ = files.read(id, true);
            let processed = completed.fetch_add(1, Ordering::Relaxed) + 1;
            let now_ms = std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            let last = last_emit_ms.load(Ordering::Relaxed);
            if processed == total
                || (now_ms.saturating_sub(last) >= 50
                    && last_emit_ms
                        .compare_exchange(last, now_ms, Ordering::Relaxed, Ordering::Relaxed)
                        .is_ok())
            {
                app_handle
                    .emit(
                        "gallery-index-progress",
                        GalleryIndexProgress {
                            stage: "Generating thumbnails",
                            processed,
                            total,
                        },
                    )
                    .ok();
            }
        });
    });
    app_handle
        .emit(
            "gallery-index-progress",
            GalleryIndexProgress {
                stage: "Ready",
                processed: images.len(),
                total: images.len(),
            },
        )
        .ok();
    Ok(images)
}

#[tauri::command]
pub async fn clear_gallery_cache(gallery_files: State<'_, GalleryFiles>) -> Result<(), String> {
    let gallery_files = gallery_files.inner().clone();
    tauri::async_runtime::spawn_blocking(move || gallery_files.clear())
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn gallery_cache_stats(
    gallery_files: State<'_, GalleryFiles>,
) -> Result<GalleryCacheStats, String> {
    let gallery_files = gallery_files.inner().clone();
    tauri::async_runtime::spawn_blocking(move || gallery_files.stats())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn prepare_output_gallery(
    app_handle: AppHandle,
    working_dir: String,
    args: Vec<String>,
    gallery_files: State<'_, GalleryFiles>,
) -> Result<Arc<Vec<OutputImage>>, String> {
    with_output_root(working_dir, args, gallery_files.inner().clone(), |root, files| {
        prepare_output_gallery_blocking(app_handle, root, files)
    })
    .await
}

#[tauri::command]
pub async fn refresh_output_images(
    working_dir: String,
    args: Vec<String>,
    gallery_files: State<'_, GalleryFiles>,
) -> Result<Arc<Vec<OutputImage>>, String> {
    with_output_root(working_dir, args, gallery_files.inner().clone(), |root, files| {
        if root.is_dir() {
            scan_output_images(root, &files)
        } else {
            Ok(Arc::default())
        }
    })
    .await
}

#[tauri::command]
pub async fn open_comfy_output_folder(working_dir: String, args: Vec<String>) -> Result<(), String> {
    let output = output_directory(&working_dir, &args)?;
    fs::create_dir_all(&output).map_err(|error| error.to_string())?;
    crate::show_in_folder(output.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn save_image_as(
    url: String,
    filename: String,
    gallery_files: State<'_, GalleryFiles>,
) -> Result<Option<String>, String> {
    let Some(target) = rfd::AsyncFileDialog::new()
        .set_file_name(crate::civitai::safe_filename(&filename))
        .save_file()
        .await
    else {
        return Ok(None);
    };
    let target = target.path().to_path_buf();
    let gallery_files = gallery_files.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = match gallery_files.local_image_path(&url) {
            Some(path) => fs::read(path).map_err(|error| error.to_string())?,
            None => download_image(&url)?,
        };
        fs::write(&target, bytes).map_err(|error| error.to_string())?;
        Ok(Some(target.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn download_image(url: &str) -> Result<Vec<u8>, String> {
    let parsed = reqwest::Url::parse(url).map_err(|error| error.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http(s) images can be saved.".into());
    }
    static CLIENT: std::sync::OnceLock<Result<reqwest::blocking::Client, String>> =
        std::sync::OnceLock::new();
    let response = crate::http_client::shared(&CLIENT, || {
        reqwest::blocking::Client::builder().timeout(std::time::Duration::from_secs(120))
    })?
    .get(parsed)
        .send()
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Image download failed with {}", response.status()));
    }
    response
        .bytes()
        .map(|bytes| bytes.to_vec())
        .map_err(|error| error.to_string())
}

fn read_png_text(
    path: &Path,
    metadata: &mut ImageMetadata,
    skip_workflow: bool,
) -> Result<(), String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut signature = [0_u8; 8];
    file.read_exact(&mut signature)
        .map_err(|error| error.to_string())?;
    if signature != [137, 80, 78, 71, 13, 10, 26, 10] {
        return Ok(());
    }

    loop {
        let mut length_bytes = [0_u8; 4];
        if file.read_exact(&mut length_bytes).is_err() {
            break;
        }
        let length = u32::from_be_bytes(length_bytes);
        if length > MAX_PNG_CHUNK_SIZE {
            return Err("PNG metadata chunk is too large".into());
        }
        let mut kind = [0_u8; 4];
        file.read_exact(&mut kind)
            .map_err(|error| error.to_string())?;
        if !matches!(&kind, b"IHDR" | b"tEXt" | b"iTXt" | b"IEND") {
            file.seek(SeekFrom::Current(length as i64 + 4))
                .map_err(|error| error.to_string())?;
            continue;
        }
        let mut data = vec![0_u8; length as usize];
        let head = if skip_workflow && matches!(&kind, b"tEXt" | b"iTXt") {
            WORKFLOW_KEYWORD.len().min(data.len())
        } else {
            0
        };
        file.read_exact(&mut data[..head])
            .map_err(|error| error.to_string())?;
        if head > 0 && data[..head] == *WORKFLOW_KEYWORD {
            file.seek(SeekFrom::Current((data.len() - head) as i64 + 4))
                .map_err(|error| error.to_string())?;
            continue;
        }
        file.read_exact(&mut data[head..])
            .map_err(|error| error.to_string())?;
        file.seek(SeekFrom::Current(4))
            .map_err(|error| error.to_string())?;

        match &kind {
            b"IHDR" if data.len() >= 8 => {
                metadata.width = u32::from_be_bytes(data[0..4].try_into().unwrap());
                metadata.height = u32::from_be_bytes(data[4..8].try_into().unwrap());
            }
            b"tEXt" => {
                if let Some(separator) = data.iter().position(|byte| *byte == 0) {
                    apply_png_text(
                        &String::from_utf8_lossy(&data[..separator]),
                        &String::from_utf8_lossy(&data[separator + 1..]),
                        metadata,
                    );
                }
            }
            b"iTXt" => {
                if let Some((keyword, text)) = parse_uncompressed_itxt(&data) {
                    apply_png_text(keyword, text, metadata);
                }
            }
            b"IEND" => break,
            _ => {}
        }
    }
    Ok(())
}

fn parse_uncompressed_itxt(data: &[u8]) -> Option<(&str, &str)> {
    let keyword_end = data.iter().position(|byte| *byte == 0)?;
    let keyword = std::str::from_utf8(&data[..keyword_end]).ok()?;
    let mut position = keyword_end + 1;
    if data.get(position)? != &0 || data.get(position + 1)? != &0 {
        return None;
    }
    position += 2;
    for _ in 0..2 {
        position += data[position..].iter().position(|byte| *byte == 0)? + 1;
    }
    Some((keyword, std::str::from_utf8(&data[position..]).ok()?))
}

fn apply_png_text(keyword: &str, text: &str, metadata: &mut ImageMetadata) {
    match keyword {
        "prompt" => {
            metadata.raw_prompt = text.to_owned();
            extract_comfy_metadata(text, metadata);
        }
        "workflow" => metadata.raw_workflow = text.to_owned(),
        "parameters" => {
            metadata.raw_prompt = text.to_owned();
            if metadata.prompt.is_empty() {
                metadata.prompt = text.to_owned();
            }
        }
        _ => {}
    }
}

fn input_text(inputs: &Value, key: &str) -> String {
    let Some(value) = inputs.get(key) else {
        return String::new();
    };
    match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => String::new(),
    }
}

fn referenced_node<'a>(
    nodes: &'a serde_json::Map<String, Value>,
    value: &Value,
) -> Option<&'a Value> {
    let id = value.as_array()?.first()?.as_str()?;
    nodes.get(id)
}

fn referenced_input(nodes: &serde_json::Map<String, Value>, value: &Value, key: &str) -> String {
    referenced_node(nodes, value)
        .and_then(|node| node.get("inputs"))
        .map(|inputs| input_text(inputs, key))
        .unwrap_or_default()
}

fn extract_comfy_metadata(raw: &str, metadata: &mut ImageMetadata) {
    let Ok(root) = serde_json::from_str::<Value>(raw) else {
        return;
    };
    let nodes_value = root.get("prompt").unwrap_or(&root);
    let Some(nodes) = nodes_value.as_object() else {
        return;
    };

    for node in nodes.values() {
        let class = node
            .get("class_type")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_lowercase();
        let title = node
            .get("_meta")
            .and_then(|value| value.get("title"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_lowercase();
        let Some(inputs) = node.get("inputs") else {
            continue;
        };

        if metadata.model.is_empty() {
            metadata.model = input_text(inputs, "ckpt_name");
            if metadata.model.is_empty() {
                metadata.model = input_text(inputs, "unet_name");
            }
        }
        if class.contains("sampler") {
            if metadata.sampler.is_empty() {
                metadata.sampler = input_text(inputs, "sampler_name");
            }
            if metadata.scheduler.is_empty() {
                metadata.scheduler = input_text(inputs, "scheduler");
            }
            if metadata.seed.is_empty() {
                metadata.seed = input_text(inputs, "seed");
                if metadata.seed.is_empty() {
                    metadata.seed = referenced_input(nodes, &inputs["seed"], "seed");
                }
            }
            if metadata.steps.is_empty() {
                metadata.steps = input_text(inputs, "steps");
            }
            if metadata.cfg.is_empty() {
                metadata.cfg = input_text(inputs, "cfg");
            }
        }
        if class.contains("prompt") {
            let prompt = input_text(inputs, "prompt");
            if title.contains("negative") {
                metadata.negative_prompt = prompt;
            } else if !prompt.is_empty() && metadata.prompt.is_empty() {
                metadata.prompt = prompt;
            }
        }
        if class == "koharusaveimage" {
            metadata.prompt = input_text(inputs, "positive");
            metadata.negative_prompt = input_text(inputs, "negative");
        }
        if class == "yeimagemetadataconnector" {
            metadata.prompt = referenced_input(nodes, &inputs["positive"], "prompt");
            metadata.negative_prompt = referenced_input(nodes, &inputs["negative"], "prompt");
        }
    }
}

#[tauri::command(async)]
pub fn read_output_image_metadata(
    working_dir: String,
    args: Vec<String>,
    path: String,
) -> Result<ImageMetadata, String> {
    let output_root = output_directory(&working_dir, &args)?
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let image_path = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !image_path.starts_with(&output_root) || !image_path.is_file() {
        return Err("Image path must be a file inside the ComfyUI output folder".into());
    }
    let mut metadata = ImageMetadata::default();
    if image_path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("png"))
    {
        read_png_text(&image_path, &mut metadata, false)?;
    }
    Ok(metadata)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serves_history_locally_and_rejects_paths_outside_root() {
        let root = std::env::temp_dir().join(format!("history-test-{}", std::process::id()));
        fs::create_dir_all(root.join("output/nested")).unwrap();
        fs::write(root.join("output/nested/image.png"), b"local image").unwrap();
        fs::write(root.join("outside.png"), b"outside").unwrap();
        let output = root.join("output");
        let path = history_image_path(&output, "nested", "image.png").unwrap();
        assert!(history_image_path(&output, "..", "outside.png").is_none());
        assert!(history_image_path(&output, "", "../outside.png").is_none());
        assert!(history_image_path(&output, "", "missing.png").is_none());
        let files = GalleryFiles::default();
        files
            .history_files
            .write()
            .unwrap()
            .insert("history-test".into(), path);
        files.files.write().unwrap().clear();
        assert_eq!(
            files.read("history-test", false).unwrap(),
            (b"local image".to_vec(), "image/png")
        );
        assert!(files
            .local_image_path("http://koharu-image.localhost/full/history-test?filename=a.png")
            .is_some());
        assert!(files
            .local_image_path("koharu-image://localhost/full/history-test")
            .is_some());
        assert!(files
            .local_image_path("http://127.0.0.1:8188/view?filename=a.png")
            .is_none());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn keeps_stable_ids_and_prunes_orphaned_thumbnails() {
        let root = std::env::temp_dir().join(format!("gallery-prune-{}", std::process::id()));
        let output = root.join("output");
        let cache = root.join("cache");
        fs::create_dir_all(&output).unwrap();
        image::RgbImage::new(8, 8).save(output.join("a.png")).unwrap();
        let files = GalleryFiles::default();
        files.set_cache_dir(cache.clone()).unwrap();
        let first = scan_output_images(output.clone(), &files).unwrap();
        let id = first[0].local_id.clone();
        fs::write(files.thumbnail_path(&id).unwrap(), b"kept").unwrap();
        fs::write(files.thumbnail_path("orphan").unwrap(), b"stale").unwrap();
        fs::write(cache.join("v3-old.jpg"), b"legacy").unwrap();
        fs::write(cache.join(format!("v4-{id}.jpg")), b"plain").unwrap();
        let second = scan_output_images(output.clone(), &files).unwrap();
        assert_eq!(second[0].local_id, id);
        assert!(files.thumbnail_path(&id).unwrap().is_file());
        assert!(!files.thumbnail_path("orphan").unwrap().exists());
        assert!(!cache.join("v3-old.jpg").exists());
        assert!(!cache.join(format!("v4-{id}.jpg")).exists());
        assert!(index_path(&output, &files).unwrap().is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn skips_workflow_text_only_when_asked() {
        let chunk = |kind: &[u8], data: &[u8]| {
            let mut bytes = (data.len() as u32).to_be_bytes().to_vec();
            bytes.extend_from_slice(kind);
            bytes.extend_from_slice(data);
            bytes.extend_from_slice(&[0; 4]);
            bytes
        };
        let path = std::env::temp_dir().join(format!("png-text-{}.png", std::process::id()));
        let mut png = vec![137, 80, 78, 71, 13, 10, 26, 10];
        png.extend(chunk(b"tEXt", b"workflow\0{\"nodes\":[]}"));
        png.extend(chunk(b"tEXt", b"parameters\0blue hair"));
        png.extend(chunk(b"IEND", b""));
        fs::write(&path, png).unwrap();

        let mut skipped = ImageMetadata::default();
        read_png_text(&path, &mut skipped, true).unwrap();
        assert_eq!(skipped.prompt, "blue hair");
        assert!(skipped.raw_workflow.is_empty());

        let mut full = ImageMetadata::default();
        read_png_text(&path, &mut full, false).unwrap();
        assert_eq!(full.raw_workflow, "{\"nodes\":[]}");
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn extracts_comfy_prompt_fields() {
        let raw = r#"{"21":{"inputs":{"prompt":"blue hair"},"class_type":"YEPrompt","_meta":{"title":"Positive"}},"17":{"inputs":{"prompt":"bad hands"},"class_type":"YEPrompt","_meta":{"title":"Negative"}},"9":{"inputs":{"steps":20,"cfg":4,"sampler_name":"euler","scheduler":"simple","seed":42},"class_type":"KSampler"}}"#;
        let mut metadata = ImageMetadata::default();
        extract_comfy_metadata(raw, &mut metadata);
        assert_eq!(metadata.prompt, "blue hair");
        assert_eq!(metadata.negative_prompt, "bad hands");
        assert_eq!(metadata.sampler, "euler");
        assert_eq!(metadata.seed, "42");
    }

    #[test]
    fn extracts_prompts_from_koharu_save_image() {
        let raw = r#"{"21":{"inputs":{"text":"blue hair","clip":["28",0]},"class_type":"CLIPTextEncode","_meta":{"title":"Positive Prompt"}},"9":{"inputs":{"steps":20,"cfg":4,"sampler_name":"euler","scheduler":"simple","seed":42,"variation_seed":7},"class_type":"KoharuKSampler"},"5":{"inputs":{"positive":"blue hair","negative":"bad hands","seed":42},"class_type":"KoharuSaveImage"}}"#;
        let mut metadata = ImageMetadata {
            prompt: "blue hair\nNegative prompt: bad hands\nSteps: 20".to_string(),
            ..ImageMetadata::default()
        };
        extract_comfy_metadata(raw, &mut metadata);
        assert_eq!(metadata.prompt, "blue hair");
        assert_eq!(metadata.negative_prompt, "bad hands");
        assert_eq!(metadata.sampler, "euler");
        assert_eq!(metadata.seed, "42");
    }

    #[test]
    fn shrinks_only_images_larger_than_the_limit() {
        let png = |width, height| {
            let mut bytes = std::io::Cursor::new(Vec::new());
            image::RgbImage::new(width, height)
                .write_to(&mut bytes, image::ImageFormat::Png)
                .unwrap();
            bytes.into_inner()
        };
        let shrunk = shrink_to_jpeg(&png(300, 600), 200, 85).unwrap();
        let shrunk = image::load_from_memory(&shrunk).unwrap();
        assert_eq!((shrunk.width(), shrunk.height()), (100, 200));
        assert!(shrink_to_jpeg(&png(200, 100), 200, 85).is_none());
        assert!(shrink_to_jpeg(b"not an image", 200, 85).is_none());
    }

    #[test]
    fn caches_small_grid_thumbnail() {
        let id = format!("thumbnail-test-{}", std::process::id());
        let source = std::env::temp_dir().join(format!("{id}.png"));
        image::RgbImage::new(400, 300).save(&source).unwrap();
        let files = GalleryFiles::default();
        files
            .files
            .write()
            .unwrap()
            .insert(id.clone(), source.clone());

        let (bytes, content_type) = files.read(&id, true).unwrap();
        let thumbnail = image::load_from_memory(&bytes).unwrap();
        assert_eq!(content_type, "image/jpeg");
        assert!(thumbnail.width() <= 400 && thumbnail.height() <= 400);
        let on_disk = fs::read(files.thumbnail_path(&id).unwrap()).unwrap();
        assert!(image::load_from_memory(&on_disk).is_err());
        assert_eq!(files.read(&id, true).unwrap().0, bytes);

        let _ = fs::remove_file(source);
        let _ = fs::remove_file(files.thumbnail_path(&id).unwrap());
    }
}
