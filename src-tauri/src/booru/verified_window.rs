use super::*;
use std::collections::BTreeMap;
use std::sync::mpsc;
use std::time::Instant;
use tauri::{WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub(crate) const LABEL: &str = "booru-cf-solver";
pub(crate) const BODY_SCHEME: &str = "koharu-page";
#[cfg(windows)]
const BODY_URL: &str = "http://koharu-page.localhost";
#[cfg(not(windows))]
const BODY_URL: &str = "koharu-page://localhost";
const HOST: &str = "konachan.com";
const POSTS_URL: &str = "https://konachan.com/post";
const IDLE_URL: &str = "https://konachan.com/robots.txt";
const PROBE_URL: &str = "https://konachan.com/post.json?limit=1&api_version=2";
const CLEARANCE_COOKIE: &str = "cf_clearance";
const VERIFY_TIMEOUT: Duration = Duration::from_secs(150);
const VERIFY_INTERVAL: Duration = Duration::from_millis(1500);
const POLL_INTERVAL: Duration = Duration::from_millis(100);
const MAX_ERROR_CHARS: usize = 20_000;
const EVAL_TIMEOUT: Duration = Duration::from_secs(5);

static APP: OnceLock<AppHandle> = OnceLock::new();
static OPENING: Mutex<()> = Mutex::new(());
static BODIES: Mutex<BTreeMap<u64, Vec<u8>>> = Mutex::new(BTreeMap::new());
static NEXT_JOB: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PageResponse {
    status: u16,
    challenge: bool,
    pub(crate) content_type: String,
    error_text: String,
    #[serde(skip)]
    pub(crate) body: Vec<u8>,
}

impl PageResponse {
    pub(crate) fn success(self, source: &str) -> Result<Self, String> {
        let status = StatusCode::from_u16(self.status).map_err(|e| e.to_string())?;
        if status.is_success() && !self.challenge {
            return Ok(self);
        }
        Err(
            access_error(source, status, self.challenge, &self.error_text).unwrap_or_else(|| {
                format!("{source} HTTP {status}: {}", truncate(&self.error_text, 300))
            }),
        )
    }

    pub(crate) fn json(self, source: &str) -> Result<Value, String> {
        serde_json::from_slice(&self.success(source)?.body).map_err(|_| format!("{source} returned invalid JSON"))
    }
}

pub(crate) fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn data_directory(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("konachan-browser"))
}

fn parse_url(url: &str) -> Result<Url, String> {
    Url::parse(url).map_err(|e| e.to_string())
}

pub(crate) fn receive_body(request: tauri::http::Request<Vec<u8>>) {
    let Ok(job) = request.uri().path().trim_matches('/').parse::<u64>() else {
        return;
    };
    if let Some(body) = BODIES
        .lock()
        .ok()
        .as_mut()
        .and_then(|bodies| bodies.get_mut(&job))
    {
        *body = request.into_body();
    }
}

fn open(app: &AppHandle, visible: bool) -> Result<WebviewWindow, String> {
    let _opening = OPENING.lock().map_err(|e| e.to_string())?;
    if let Some(window) = app.get_webview_window(LABEL) {
        return Ok(window);
    }
    let url = parse_url(if visible { POSTS_URL } else { IDLE_URL })?;
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title(format!("Konachan - {}", app.package_info().name))
        .inner_size(1000.0, 760.0)
        .visible(visible)
        .data_directory(data_directory(app)?)
        .build()
        .map_err(|e| format!("Failed to create verification window: {e}"))
}

fn evaluate(window: &WebviewWindow, script: String) -> Result<Value, String> {
    let (sender, receiver) = mpsc::channel();
    window
        .eval_with_callback(script, move |result| {
            let _ = sender.send(result);
        })
        .map_err(|e| e.to_string())?;
    let result = receiver
        .recv_timeout(EVAL_TIMEOUT)
        .map_err(|_| "the Konachan window did not respond".to_string())?;
    serde_json::from_str(&result).map_err(|e| e.to_string())
}

fn start_script(url: &Url, job: u64, timeout: Duration) -> String {
    let origin = Value::from(url.origin().ascii_serialization());
    let target = Value::from(url.as_str());
    let timeout = timeout.as_millis();
    format!(
        r#"(() => {{
  if (location.origin !== {origin}) return false;
  const jobs = (window.__koharuJobs ??= {{}});
  jobs[{job}] = 'pending';
  fetch({target}, {{ mode: 'same-origin', signal: AbortSignal.timeout({timeout}) }})
    .then(async (response) => {{
      const blob = await response.blob();
      if (blob.size > {MAX_MEDIA_BYTES}) throw new Error('response exceeds 100 MiB');
      const challenge = response.headers.get('cf-mitigated') === 'challenge';
      const received = response.ok && !challenge;
      if (received) {{
        await fetch('{BODY_URL}/{job}', {{
          method: 'POST',
          mode: 'no-cors',
          body: await blob.arrayBuffer()
        }});
      }}
      return {{
        status: response.status,
        challenge,
        contentType: response.headers.get('content-type') ?? '',
        errorText: received ? '' : (await blob.text()).slice(0, {MAX_ERROR_CHARS})
      }};
    }})
    .catch((error) => ({{ error: String(error) }}))
    .then((result) => {{ jobs[{job}] = result; }});
  return true;
}})()"#
    )
}

fn poll_script(job: u64) -> String {
    format!(
        r#"(() => {{
  const jobs = window.__koharuJobs ?? {{}};
  const result = jobs[{job}] ?? null;
  if (result !== 'pending') delete jobs[{job}];
  return result;
}})()"#
    )
}

fn request(window: &WebviewWindow, url: &Url, timeout: Duration) -> Result<PageResponse, String> {
    let job = NEXT_JOB.fetch_add(1, Ordering::Relaxed);
    BODIES
        .lock()
        .map_err(|e| e.to_string())?
        .insert(job, Vec::new());
    let response = run_job(window, url, job, timeout);
    let body = BODIES
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&job)
        .unwrap_or_default();
    response.map(|response| PageResponse { body, ..response })
}

fn run_job(
    window: &WebviewWindow,
    url: &Url,
    job: u64,
    timeout: Duration,
) -> Result<PageResponse, String> {
    let deadline = Instant::now() + timeout;
    while evaluate(window, start_script(url, job, timeout))? != Value::Bool(true) {
        if Instant::now() >= deadline {
            return Err(format!("{HOST} did not load in time"));
        }
        thread::sleep(POLL_INTERVAL);
    }
    loop {
        thread::sleep(POLL_INTERVAL);
        let result = evaluate(window, poll_script(job))?;
        if result.is_null() {
            return Err(format!("{HOST} request was interrupted by a page change"));
        }
        if let Some(error) = result.get("error") {
            return Err(format!("{HOST} request failed: {}", string(Some(error))));
        }
        if result != "pending" {
            return serde_json::from_value(result).map_err(|e| e.to_string());
        }
        if Instant::now() >= deadline + EVAL_TIMEOUT {
            return Err(format!("{HOST} request timed out"));
        }
    }
}

/// `None` when the URL has no verified session, so the caller sends the request itself.
pub(crate) fn get(url: &Url) -> Result<Option<PageResponse>, String> {
    let Some(app) = APP.get().filter(|_| url.host_str() == Some(HOST)) else {
        return Ok(None);
    };
    let settings = settings(app)?;
    if settings
        .credentials
        .konachan
        .get("cookie")
        .is_none_or(|cookie| cookie.is_empty())
    {
        return Ok(None);
    }
    let window = open(app, false)?;
    let response = request(&window, url, Duration::from_secs(settings.timeout))?;
    Ok((!response.challenge).then_some(response))
}

/// Waits for the user to pass the check and returns the clearance cookie.
pub(crate) fn verify(app: &AppHandle) -> Result<String, String> {
    let window = match app.get_webview_window(LABEL) {
        Some(window) => {
            if !window.is_visible().map_err(|e| e.to_string())? {
                window.navigate(parse_url(POSTS_URL)?).map_err(|e| e.to_string())?;
                window.show().map_err(|e| e.to_string())?;
            }
            window
        }
        None => open(app, true)?,
    };
    let _ = window.set_focus();

    let probe = parse_url(PROBE_URL)?;
    let deadline = Instant::now() + VERIFY_TIMEOUT;
    let mut last_error = None;
    while Instant::now() < deadline {
        thread::sleep(VERIFY_INTERVAL);
        let Ok(cookies) = window.cookies_for_url(probe.clone()) else {
            if window.url().is_err() {
                return Err("Verification was cancelled (window closed).".into());
            }
            continue;
        };
        let Some(clearance) = cookies
            .iter()
            .find(|cookie| cookie.name() == CLEARANCE_COOKIE && !cookie.value().is_empty())
        else {
            continue;
        };
        match request(&window, &probe, Duration::from_secs(15)).and_then(|r| r.json(HOST)) {
            Ok(_) => {
                let _ = window.hide();
                let _ = window.eval("document.documentElement.replaceChildren()");
                return Ok(format!("{CLEARANCE_COOKIE}={}", clearance.value()));
            }
            Err(error) => last_error = Some(error),
        }
    }
    Err(match last_error {
        Some(error) => {
            let reason = error.trim_end_matches(" Please solve the Cloudflare challenge to proceed.");
            format!("The verification window received clearance, but the gallery still could not load Konachan (R18). {reason} You can browse in the Konachan window while it is open.")
        }
        None => "The gallery did not receive clearance in time. You can continue in the Konachan window.".into(),
    })
}

pub(crate) fn clear(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        return window.clear_all_browsing_data().map_err(|e| e.to_string());
    }
    let directory = data_directory(app)?;
    if directory.exists() {
        fs::remove_dir_all(directory).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(status: u16, challenge: bool, text: &str) -> PageResponse {
        PageResponse {
            status,
            challenge,
            content_type: "application/json".into(),
            error_text: text.into(),
            body: text.into(),
        }
    }

    #[test]
    fn decodes_json_from_the_page() {
        let page = response(200, false, r#"{"posts": []}"#);
        assert_eq!(
            page.json(HOST).unwrap(),
            serde_json::json!({"posts": []})
        );
    }

    #[test]
    fn reports_a_challenge_as_unverified() {
        let error = response(403, true, "").json(HOST).unwrap_err();
        assert!(error.starts_with("konachan.com request was blocked by Cloudflare verification"));
    }

    #[test]
    fn reports_other_http_errors() {
        let error = response(500, false, "oops")
            .json(HOST)
            .unwrap_err();
        assert_eq!(error, "konachan.com HTTP 500 Internal Server Error: oops");
    }

    #[test]
    fn stores_bodies_only_for_open_jobs() {
        let send = |job: u64| {
            receive_body(
                tauri::http::Request::builder()
                    .uri(format!("{BODY_URL}/{job}"))
                    .body(vec![1, 2, 3])
                    .unwrap(),
            )
        };
        BODIES.lock().unwrap().insert(u64::MAX, Vec::new());
        send(u64::MAX);
        send(u64::MAX - 1);
        let mut bodies = BODIES.lock().unwrap();
        assert_eq!(bodies.remove(&u64::MAX), Some(vec![1, 2, 3]));
        assert!(!bodies.contains_key(&(u64::MAX - 1)));
    }

    #[test]
    fn leaves_other_hosts_to_the_http_client() {
        let url = Url::parse("https://konachan.net/post.json").unwrap();
        assert!(get(&url).unwrap().is_none());
    }
}
