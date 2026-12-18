use flate2::read::GzDecoder;
use reqwest::blocking::{Client, Response};
use reqwest::header::{ACCEPT, CONTENT_TYPE, LINK};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Reverse;
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Manager};

const DATASET_URL: &str =
    "https://huggingface.co/datasets/hide1/MOSS-Image-Character-Catalog/resolve/main";
const HF_API_URL: &str = "https://huggingface.co/api/datasets/hide1/MOSS-Image-Character-Catalog";
const LFS_BATCH_URL: &str =
    "https://huggingface.co/datasets/hide1/MOSS-Image-Character-Catalog.git/info/lfs/objects/batch";
const CATALOG_FILE: &str = "catalog.json.gz";
const CATEGORIES_FILE: &str = "style-categories.json";
const REFRESH_AFTER: Duration = Duration::from_secs(7 * 24 * 3600);
const DEFAULT_PAGE_SIZE: usize = 60;
const MAX_PAGE_SIZE: usize = 200;
const COPYRIGHT_FACET_LIMIT: usize = 300;

static CATALOG: Mutex<Option<Arc<Catalog>>> = Mutex::new(None);

// Raw dataset shape
#[derive(Deserialize)]
struct RawCatalog {
    entries: Vec<RawEntry>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct RawFacets {
    hair_color: Vec<String>,
    hair_length: Vec<String>,
    eye_color: Vec<String>,
    gender: Vec<String>,
    outfit: Vec<String>,
}

#[derive(Deserialize)]
struct RawEntry {
    id: String,
    key: String,
    name: String,
    copyright: String,
    kind: String,
    added_at: String,
    #[serde(default)]
    copy_tags: String,
    #[serde(default)]
    copy_prompt: String,
    reuse_generation_prompt: Option<String>,
    generation_prompt: Option<String>,
    source_count: Option<u32>,
    #[serde(default)]
    facets: RawFacets,
    #[serde(default)]
    hidden: bool,
    #[serde(default)]
    deleted: bool,
}

#[derive(Deserialize)]
struct RawCategory {
    id: String,
    en: String,
}

#[derive(Deserialize)]
struct RawCategories {
    categories: Vec<RawCategory>,
    assignments: HashMap<String, String>,
}

// Served catalog
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MossEntry {
    id: String,
    name: String,
    copyright: String,
    kind: String,
    tags: String,
    caption: String,
    prompt: String,
    source_count: u32,
    gender: Vec<String>,
    hair_color: Vec<String>,
    hair_length: Vec<String>,
    eye_color: Vec<String>,
    outfit: Vec<String>,
    category: Option<String>,
    added_at: String,
    #[serde(skip)]
    search_text: String,
}

#[derive(Serialize, Clone)]
pub struct FacetValue {
    value: String,
    label: String,
    count: usize,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MossFacets {
    characters: usize,
    styles: usize,
    copyright: Vec<FacetValue>,
    gender: Vec<FacetValue>,
    hair_color: Vec<FacetValue>,
    hair_length: Vec<FacetValue>,
    eye_color: Vec<FacetValue>,
    outfit: Vec<FacetValue>,
    category: Vec<FacetValue>,
}

struct Catalog {
    entries: Vec<MossEntry>,
    facets: MossFacets,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MossQuery {
    query: Option<String>,
    kind: Option<String>,
    id: Option<String>,
    copyright: Option<String>,
    gender: Option<String>,
    hair_color: Option<String>,
    hair_length: Option<String>,
    eye_color: Option<String>,
    outfit: Option<String>,
    category: Option<String>,
    sort: Option<String>,
    seed: Option<u64>,
    page: Option<usize>,
    page_size: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossPage {
    total: usize,
    page: usize,
    pages: usize,
    page_size: usize,
    results: Vec<MossEntry>,
}

// Download and cache
fn client() -> Result<&'static Client, String> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .user_agent("Koharu/1.0 (MOSS Catalog)")
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(180))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn checked(response: reqwest::Result<Response>, what: &str) -> Result<Response, String> {
    let response = response.map_err(|e| format!("{what}: {e}"))?;
    match response.status() {
        status if status.is_success() => Ok(response),
        StatusCode::TOO_MANY_REQUESTS => Err(format!(
            "Hugging Face rate limit reached while fetching {what}. Wait a few minutes and try again."
        )),
        status => Err(format!("Hugging Face returned {status} for {what}")),
    }
}

fn fetch(path: &str) -> Result<Vec<u8>, String> {
    let response = checked(client()?.get(format!("{DATASET_URL}/{path}")).send(), path)?;
    Ok(response.bytes().map_err(|e| e.to_string())?.to_vec())
}

fn is_fresh(path: &Path) -> bool {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|age| age < REFRESH_AFTER)
}

fn cached_file(dir: &Path, name: &str, force_refresh: bool) -> Result<Vec<u8>, String> {
    let path = dir.join(name);
    if !force_refresh && is_fresh(&path) {
        if let Ok(bytes) = fs::read(&path) {
            return Ok(bytes);
        }
    }
    match fetch(name) {
        Ok(bytes) => {
            let partial = dir.join(format!("{name}.part"));
            fs::write(&partial, &bytes)
                .and_then(|()| fs::rename(&partial, &path))
                .map_err(|e| e.to_string())?;
            Ok(bytes)
        }
        Err(error) => fs::read(&path).map_err(|_| error),
    }
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("moss_catalog");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

// Catalog building
fn facet_values(counts: HashMap<String, usize>, limit: usize) -> Vec<FacetValue> {
    let mut values: Vec<FacetValue> = counts
        .into_iter()
        .map(|(value, count)| FacetValue {
            label: value.clone(),
            value,
            count,
        })
        .collect();
    values.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.value.cmp(&b.value)));
    values.truncate(limit);
    values
}

fn count_into(counts: &mut HashMap<String, usize>, values: &[String]) {
    for value in values {
        *counts.entry(value.clone()).or_default() += 1;
    }
}

fn build_catalog(raw: RawCatalog, categories: RawCategories) -> Catalog {
    let category_labels: HashMap<&str, &str> = categories
        .categories
        .iter()
        .map(|category| (category.id.as_str(), category.en.as_str()))
        .collect();

    let entries: Vec<MossEntry> = raw
        .entries
        .into_iter()
        .filter(|entry| !entry.hidden && !entry.deleted)
        .map(|entry| {
            let category = categories.assignments.get(&entry.key).cloned();
            let search_text =
                format!("{} {} {}", entry.name, entry.copyright, entry.copy_tags).to_lowercase();
            MossEntry {
                prompt: entry
                    .reuse_generation_prompt
                    .or(entry.generation_prompt)
                    .unwrap_or_else(|| entry.copy_prompt.clone()),
                id: entry.id,
                name: entry.name,
                copyright: entry.copyright,
                kind: entry.kind,
                tags: entry.copy_tags,
                caption: entry.copy_prompt,
                source_count: entry.source_count.unwrap_or(0),
                gender: entry.facets.gender,
                hair_color: entry.facets.hair_color,
                hair_length: entry.facets.hair_length,
                eye_color: entry.facets.eye_color,
                outfit: entry.facets.outfit,
                category,
                added_at: entry.added_at,
                search_text,
            }
        })
        .collect();

    let mut copyright = HashMap::new();
    let mut gender = HashMap::new();
    let mut hair_color = HashMap::new();
    let mut hair_length = HashMap::new();
    let mut eye_color = HashMap::new();
    let mut outfit = HashMap::new();
    let mut category = HashMap::new();
    for entry in &entries {
        if entry.kind == "style" {
            if let Some(id) = &entry.category {
                *category.entry(id.clone()).or_default() += 1;
            }
            continue;
        }
        *copyright.entry(entry.copyright.clone()).or_default() += 1;
        count_into(&mut gender, &entry.gender);
        count_into(&mut hair_color, &entry.hair_color);
        count_into(&mut hair_length, &entry.hair_length);
        count_into(&mut eye_color, &entry.eye_color);
        count_into(&mut outfit, &entry.outfit);
    }

    let mut category = facet_values(category, usize::MAX);
    for value in &mut category {
        if let Some(label) = category_labels.get(value.value.as_str()) {
            value.label = (*label).to_string();
        }
    }

    let styles = entries.iter().filter(|entry| entry.kind == "style").count();
    let facets = MossFacets {
        characters: entries.len() - styles,
        styles,
        copyright: facet_values(copyright, COPYRIGHT_FACET_LIMIT),
        gender: facet_values(gender, usize::MAX),
        hair_color: facet_values(hair_color, usize::MAX),
        hair_length: facet_values(hair_length, usize::MAX),
        eye_color: facet_values(eye_color, usize::MAX),
        outfit: facet_values(outfit, COPYRIGHT_FACET_LIMIT),
        category,
    };
    Catalog { entries, facets }
}

fn load_catalog(app: &AppHandle, force_refresh: bool) -> Result<Arc<Catalog>, String> {
    let mut slot = CATALOG.lock().unwrap_or_else(PoisonError::into_inner);
    if !force_refresh {
        if let Some(catalog) = slot.as_ref() {
            return Ok(catalog.clone());
        }
    }
    let dir = cache_dir(app)?;
    let catalog_bytes = cached_file(&dir, CATALOG_FILE, force_refresh)?;
    let categories_bytes = cached_file(&dir, CATEGORIES_FILE, force_refresh)?;
    let mut catalog_json = Vec::new();
    GzDecoder::new(catalog_bytes.as_slice())
        .read_to_end(&mut catalog_json)
        .map_err(|e| format!("Invalid MOSS catalog: {e}"))?;
    let raw: RawCatalog =
        serde_json::from_slice(&catalog_json).map_err(|e| format!("Invalid MOSS catalog: {e}"))?;
    let categories: RawCategories = serde_json::from_slice(&categories_bytes)
        .map_err(|e| format!("Invalid MOSS style categories: {e}"))?;
    let catalog = Arc::new(build_catalog(raw, categories));
    *slot = Some(catalog.clone());
    Ok(catalog)
}

// Search
fn has_value(values: &[String], wanted: &Option<String>) -> bool {
    wanted
        .as_deref()
        .is_none_or(|wanted| values.iter().any(|value| value == wanted))
}

fn matches(entry: &MossEntry, query: &MossQuery, terms: &[String]) -> bool {
    query.kind.as_deref().is_none_or(|kind| entry.kind == kind)
        && query.id.as_deref().is_none_or(|id| entry.id == id)
        && query
            .copyright
            .as_deref()
            .is_none_or(|copyright| entry.copyright == copyright)
        && query
            .category
            .as_deref()
            .is_none_or(|category| entry.category.as_deref() == Some(category))
        && has_value(&entry.gender, &query.gender)
        && has_value(&entry.hair_color, &query.hair_color)
        && has_value(&entry.hair_length, &query.hair_length)
        && has_value(&entry.eye_color, &query.eye_color)
        && has_value(&entry.outfit, &query.outfit)
        && terms.iter().all(|term| entry.search_text.contains(term))
}

fn name_rank(entry: &MossEntry, phrase: &str) -> u8 {
    if phrase.is_empty() {
        return 0;
    }
    let name = entry.name.to_lowercase();
    if name == phrase {
        3
    } else if name.starts_with(phrase) {
        2
    } else if name.contains(phrase) {
        1
    } else {
        0
    }
}

fn random_key(seed: u64, id: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    (seed, id).hash(&mut hasher);
    hasher.finish()
}

fn search(catalog: &Catalog, query: &MossQuery) -> MossPage {
    let phrase = query.query.as_deref().unwrap_or("").trim().to_lowercase();
    let terms: Vec<String> = phrase.split_whitespace().map(str::to_owned).collect();
    let mut hits: Vec<&MossEntry> = catalog
        .entries
        .iter()
        .filter(|entry| matches(entry, query, &terms))
        .collect();

    match query.sort.as_deref() {
        Some("az") => hits.sort_by_cached_key(|entry| entry.name.to_lowercase()),
        Some("newest") => hits.sort_by(|a, b| b.added_at.cmp(&a.added_at)),
        Some("random") => {
            let seed = query.seed.unwrap_or(0);
            hits.sort_by_cached_key(|entry| random_key(seed, &entry.id));
        }
        _ => hits
            .sort_by_cached_key(|entry| Reverse((name_rank(entry, &phrase), entry.source_count))),
    }

    let page_size = query
        .page_size
        .unwrap_or(DEFAULT_PAGE_SIZE)
        .clamp(1, MAX_PAGE_SIZE);
    let total = hits.len();
    let pages = total.div_ceil(page_size).max(1);
    let page = query.page.unwrap_or(1).max(1);
    let results = hits
        .into_iter()
        .skip((page - 1) * page_size)
        .take(page_size)
        .cloned()
        .collect();
    MossPage {
        total,
        page,
        pages,
        page_size,
        results,
    }
}

// Commands
#[tauri::command]
pub async fn moss_catalog_search(
    app_handle: AppHandle,
    query: MossQuery,
) -> Result<MossPage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        load_catalog(&app_handle, false).map(|catalog| search(&catalog, &query))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn moss_catalog_facets(
    app_handle: AppHandle,
    force_refresh: Option<bool>,
) -> Result<MossFacets, String> {
    tauri::async_runtime::spawn_blocking(move || {
        load_catalog(&app_handle, force_refresh.unwrap_or(false))
            .map(|catalog| catalog.facets.clone())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Local dataset
const DATASET_DIR_KEY: &str = "moss_catalog_dataset_dir";
const DATASET_ROOT_FILES: [&str; 4] = [CATALOG_FILE, CATEGORIES_FILE, "LICENSE", "NOTICE.md"];
const DOWNLOAD_WORKERS: usize = 32;
const TREE_PAGE_SIZE: usize = 1000;
const LFS_BATCH_SIZE: usize = 500;
const LFS_MEDIA_TYPE: &str = "application/vnd.git-lfs+json";

static DATASET_DIR: Mutex<Option<Option<PathBuf>>> = Mutex::new(None);
static DOWNLOAD: Mutex<DownloadProgress> = Mutex::new(DownloadProgress {
    running: false,
    done: 0,
    total: 0,
    failed: 0,
    error: None,
});
static CANCEL_DOWNLOAD: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone)]
pub struct DownloadProgress {
    running: bool,
    done: usize,
    total: usize,
    failed: usize,
    error: Option<String>,
}

#[derive(Deserialize)]
struct TreeFile {
    path: String,
    lfs: Option<LfsPointer>,
}

#[derive(Deserialize, Serialize)]
struct LfsPointer {
    oid: String,
    size: u64,
}

#[derive(Deserialize)]
struct LfsBatch {
    objects: Vec<LfsObject>,
}

#[derive(Deserialize)]
struct LfsObject {
    oid: String,
    actions: Option<LfsActions>,
}

#[derive(Deserialize)]
struct LfsActions {
    download: LfsLink,
}

#[derive(Deserialize)]
struct LfsLink {
    href: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetStatus {
    dir: Option<PathBuf>,
    download: DownloadProgress,
}

fn download_progress() -> std::sync::MutexGuard<'static, DownloadProgress> {
    DOWNLOAD.lock().unwrap_or_else(PoisonError::into_inner)
}

fn dataset_dir(app: &AppHandle) -> Option<PathBuf> {
    DATASET_DIR
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get_or_insert_with(|| {
            crate::app_data::load_app_data_entry(app, "config", DATASET_DIR_KEY)
                .ok()
                .flatten()
                .and_then(|value| value.as_str().map(PathBuf::from))
        })
        .clone()
}

fn dataset_paths(entries: &[MossEntry]) -> HashSet<String> {
    ["images", "thumbnails"]
        .into_iter()
        .flat_map(|folder| {
            entries.iter().map(move |entry| {
                let shard = entry.id.get(..2).unwrap_or_default();
                format!("{folder}/{shard}/{}.webp", entry.id)
            })
        })
        .filter(|path| is_media_path(path))
        .collect()
}

fn write_dataset_file(dir: &Path, path: &str, bytes: &[u8]) -> Result<(), String> {
    let target = dir.join(path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let partial = dir.join(format!("{path}.part"));
    fs::write(&partial, bytes)
        .and_then(|()| fs::rename(&partial, &target))
        .map_err(|e| format!("{path}: {e}"))
}

fn next_link(link: &str) -> Option<String> {
    link.split(',')
        .find(|part| part.contains("rel=\"next\""))?
        .split(['<', '>'])
        .nth(1)
        .map(str::to_owned)
}

fn lfs_download_urls(files: &[TreeFile]) -> Result<HashMap<String, String>, String> {
    let objects: Vec<&LfsPointer> = files.iter().filter_map(|file| file.lfs.as_ref()).collect();
    let body = serde_json::json!({
        "operation": "download",
        "transfers": ["basic"],
        "objects": objects,
    });
    let request = client()?
        .post(LFS_BATCH_URL)
        .header(ACCEPT, LFS_MEDIA_TYPE)
        .header(CONTENT_TYPE, LFS_MEDIA_TYPE)
        .body(body.to_string())
        .send();
    let batch: LfsBatch = checked(request, "the download links")?
        .json()
        .map_err(|e| e.to_string())?;
    Ok(batch
        .objects
        .into_iter()
        .filter_map(|object| Some((object.oid, object.actions?.download.href)))
        .collect())
}

fn download_lfs_file(
    dir: &Path,
    file: &TreeFile,
    urls: &HashMap<String, String>,
) -> Result<(), String> {
    let Some((lfs, url)) = file
        .lfs
        .as_ref()
        .and_then(|lfs| Some((lfs, urls.get(&lfs.oid)?)))
    else {
        return Err(format!("{}: no download link", file.path));
    };
    let bytes = checked(client()?.get(url).send(), &file.path)?
        .bytes()
        .map_err(|e| format!("{}: {e}", file.path))?;
    if hex::encode(Sha256::digest(&bytes)) != lfs.oid {
        return Err(format!("{}: checksum mismatch", file.path));
    }
    write_dataset_file(dir, &file.path, &bytes)
}

fn download_page(dir: &Path, files: &[TreeFile]) -> Result<(), String> {
    let urls = lfs_download_urls(files)?;
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        for _ in 0..DOWNLOAD_WORKERS {
            scope.spawn(|| {
                while !CANCEL_DOWNLOAD.load(Ordering::Relaxed) {
                    let Some(file) = files.get(next.fetch_add(1, Ordering::Relaxed)) else {
                        break;
                    };
                    let result = download_lfs_file(dir, file, &urls);
                    let mut progress = download_progress();
                    progress.done += 1;
                    if let Err(error) = result {
                        progress.failed += 1;
                        progress.error = Some(error);
                    }
                }
            });
        }
    });
    Ok(())
}

fn download_dataset(app: &AppHandle, dir: &Path) -> Result<(), String> {
    for name in DATASET_ROOT_FILES {
        write_dataset_file(dir, name, &fetch(name)?)?;
    }
    let catalog = load_catalog(app, false)?;
    let wanted = dataset_paths(&catalog.entries);
    let present = wanted
        .iter()
        .filter(|path| dir.join(path).is_file())
        .count();
    {
        let mut progress = download_progress();
        progress.total = wanted.len();
        progress.done = present;
    }
    for folder in ["images", "thumbnails"] {
        let mut page = Some(format!(
            "{HF_API_URL}/tree/main/{folder}?recursive=true&limit={TREE_PAGE_SIZE}"
        ));
        while let Some(url) = page.take() {
            if CANCEL_DOWNLOAD.load(Ordering::Relaxed) {
                return Ok(());
            }
            let response = checked(client()?.get(&url).send(), "the file list")?;
            page = response
                .headers()
                .get(LINK)
                .and_then(|value| value.to_str().ok())
                .and_then(next_link);
            let listed: Vec<TreeFile> = response.json().map_err(|e| e.to_string())?;
            let missing: Vec<TreeFile> = listed
                .into_iter()
                .filter(|file| {
                    file.lfs.is_some()
                        && wanted.contains(&file.path)
                        && !dir.join(&file.path).is_file()
                })
                .collect();
            for batch in missing.chunks(LFS_BATCH_SIZE) {
                download_page(dir, batch)?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn moss_catalog_dataset_status(app_handle: AppHandle) -> DatasetStatus {
    DatasetStatus {
        dir: dataset_dir(&app_handle),
        download: download_progress().clone(),
    }
}

#[tauri::command(async)]
pub fn moss_catalog_set_dataset_dir(
    app_handle: AppHandle,
    dir: Option<String>,
) -> Result<(), String> {
    if download_progress().running {
        return Err("Stop the dataset download before changing the folder.".into());
    }
    let dir = dir
        .map(|dir| PathBuf::from(dir.trim().trim_matches('"')))
        .filter(|dir| !dir.as_os_str().is_empty());
    if let Some(dir) = &dir {
        if !dir.is_absolute() {
            return Err("Choose an absolute folder path.".into());
        }
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::app_data::save_app_data_entry(
        &app_handle,
        "config",
        DATASET_DIR_KEY,
        serde_json::json!(dir),
    )?;
    *DATASET_DIR.lock().unwrap_or_else(PoisonError::into_inner) = Some(dir);
    Ok(())
}

#[tauri::command]
pub fn moss_catalog_download_dataset(app_handle: AppHandle) -> Result<(), String> {
    let dir = dataset_dir(&app_handle).ok_or("Choose a dataset folder first.")?;
    {
        let mut progress = download_progress();
        if progress.running {
            return Err("The dataset is already downloading.".into());
        }
        *progress = DownloadProgress {
            running: true,
            done: 0,
            total: 0,
            failed: 0,
            error: None,
        };
    }
    CANCEL_DOWNLOAD.store(false, Ordering::Relaxed);
    std::thread::spawn(move || {
        let result = download_dataset(&app_handle, &dir);
        let mut progress = download_progress();
        progress.running = false;
        if let Err(error) = result {
            progress.error = Some(error);
        }
    });
    Ok(())
}

#[tauri::command]
pub fn moss_catalog_cancel_download() {
    CANCEL_DOWNLOAD.store(true, Ordering::Relaxed);
}

// Image proxy
fn is_media_path(path: &str) -> bool {
    let mut parts = path.split('/');
    let (Some(folder), Some(shard), Some(file), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    let is_hex = |text: &str| text.bytes().all(|byte| byte.is_ascii_hexdigit());
    let Some(id) = file.strip_suffix(".webp") else {
        return false;
    };
    matches!(folder, "images" | "thumbnails")
        && shard.len() == 2
        && is_hex(shard)
        && id.len() == 32
        && is_hex(id)
        && id.starts_with(shard)
}

pub fn media(app: &AppHandle, path: &str) -> Option<(Vec<u8>, String)> {
    if !is_media_path(path) {
        return None;
    }
    dataset_dir(app)
        .and_then(|dir| fs::read(dir.join(path)).ok())
        .or_else(|| fetch(path).ok())
        .map(|bytes| (bytes, "image/webp".to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, kind: &str, source_count: u32) -> RawEntry {
        RawEntry {
            id: format!("{name}-id"),
            key: format!("user/{name}-id"),
            name: name.into(),
            copyright: "series".into(),
            kind: kind.into(),
            added_at: "2026-10-17".into(),
            copy_tags: format!("{name}, series, 1girl"),
            copy_prompt: String::new(),
            reuse_generation_prompt: None,
            generation_prompt: None,
            source_count: Some(source_count),
            facets: RawFacets {
                hair_color: vec!["blue hair".into()],
                ..RawFacets::default()
            },
            hidden: false,
            deleted: false,
        }
    }

    fn catalog(entries: Vec<RawEntry>) -> Catalog {
        build_catalog(
            RawCatalog { entries },
            RawCategories {
                categories: Vec::new(),
                assignments: HashMap::new(),
            },
        )
    }

    fn names(page: &MossPage) -> Vec<&str> {
        page.results
            .iter()
            .map(|entry| entry.name.as_str())
            .collect()
    }

    #[test]
    fn ranks_exact_name_above_popular_partial_matches() {
        let catalog = catalog(vec![
            entry("miku fan", "character", 900),
            entry("miku", "character", 10),
        ]);
        let query = MossQuery {
            query: Some("Miku".into()),
            ..MossQuery::default()
        };
        assert_eq!(names(&search(&catalog, &query)), ["miku", "miku fan"]);
    }

    #[test]
    fn filters_by_kind_and_facet() {
        let catalog = catalog(vec![entry("a", "character", 1), entry("b", "style", 1)]);
        let query = MossQuery {
            kind: Some("character".into()),
            hair_color: Some("blue hair".into()),
            ..MossQuery::default()
        };
        assert_eq!(names(&search(&catalog, &query)), ["a"]);
        assert_eq!(catalog.facets.styles, 1);
    }

    #[test]
    fn paginates_results() {
        let catalog = catalog(
            (0..5)
                .map(|i| entry(&format!("c{i}"), "character", i))
                .collect(),
        );
        let query = MossQuery {
            page: Some(3),
            page_size: Some(2),
            ..MossQuery::default()
        };
        let page = search(&catalog, &query);
        assert_eq!((page.total, page.pages, names(&page)), (5, 3, vec!["c0"]));
    }

    #[test]
    fn lists_dataset_files_and_skips_unsafe_ids() {
        let mut catalog = catalog(vec![entry("a", "character", 1), entry("b", "character", 1)]);
        catalog.entries[0].id = "89bd1748a67b5fce996a823d2f784cfb".into();
        catalog.entries[1].id = "../../evil".into();
        let mut paths: Vec<String> = dataset_paths(&catalog.entries).into_iter().collect();
        paths.sort();
        assert_eq!(
            paths,
            [
                "images/89/89bd1748a67b5fce996a823d2f784cfb.webp",
                "thumbnails/89/89bd1748a67b5fce996a823d2f784cfb.webp"
            ]
        );
    }

    #[test]
    fn reads_next_page_from_link_header() {
        let link = r#"<https://hf.co/api/tree?limit=1000&cursor=abc%3D>; rel="next""#;
        assert_eq!(
            next_link(link).as_deref(),
            Some("https://hf.co/api/tree?limit=1000&cursor=abc%3D")
        );
        assert_eq!(next_link(r#"<https://hf.co/a>; rel="prev""#), None);
    }

    #[test]
    fn accepts_only_dataset_media_paths() {
        assert!(is_media_path(
            "thumbnails/89/89bd1748a67b5fce996a823d2f784cfb.webp"
        ));
        assert!(!is_media_path(
            "thumbnails/00/89bd1748a67b5fce996a823d2f784cfb.webp"
        ));
        assert!(!is_media_path("catalog.json.gz"));
        assert!(!is_media_path(
            "images/89/../89bd1748a67b5fce996a823d2f784cfb.webp"
        ));
    }
}
