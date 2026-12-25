use notify_debouncer_mini::{new_debouncer, DebouncedEventKind};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, WebviewWindowBuilder};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

// Global flags for logging
static LOGGING_ENABLED: AtomicBool = AtomicBool::new(false);
static VERBOSE_LOGGING: AtomicBool = AtomicBool::new(false);

// Sync cooldown: skip redundant syncs within 10 seconds
static LAST_SYNC_TIME: Mutex<Option<Instant>> = Mutex::new(None);
const SYNC_COOLDOWN_SECS: u64 = 10;

/// Embedded bd rewrites the manifest even during reads. Its bytes, not its mtime,
/// identify a change. Include the path so redirects cannot reuse another database's revision.
#[derive(Clone, PartialEq)]
enum PollRevision {
    Embedded(PathBuf, Vec<u8>),
    Mtime(std::time::SystemTime),
}

static LAST_POLL_REVISION: LazyLock<Mutex<HashMap<String, PollRevision>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Cached poll result; valid until the database changes or TTL expires.
struct PollCacheEntry {
    includes_infra: bool,
    revision: PollRevision,
    raw_open: Vec<BdRawIssue>,
    raw_closed: Vec<BdRawIssue>,
    raw_ready: Vec<BdRawIssue>,
    captured_at: std::time::Instant,
}

/// Per-project in-process memo: cwd → PollCacheEntry.
static POLL_MEMO: LazyLock<Mutex<HashMap<String, PollCacheEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Hard TTL for POLL_MEMO entries — even if mtime appears unchanged, force refresh
/// after this many seconds (safety net for low-resolution FS clocks).
const POLL_MEMO_TTL_SECS: u64 = 60;

// Tracks projects for which we've already logged a Dolt cold-start timing.
// Used by [`bd_poll_data`] to emit `[perf:dolt_coldstart]` only on the first
// bd_poll_data call per Dolt-backed project per process lifetime.
static DOLT_COLDSTART_LOGGED: LazyLock<Mutex<std::collections::HashSet<String>>> =
    LazyLock::new(|| Mutex::new(std::collections::HashSet::new()));

type BdVersion = (u32, u32, u32);

/// The validated path and capability cache become visible together, only after persistence.
struct ActiveBd {
    binary: String,
    version: String,
    tuple: BdVersion,
}

static ACTIVE_BD: Mutex<Option<ActiveBd>> = Mutex::new(None);
static CLI_READY: AtomicBool = AtomicBool::new(false);

// Global child process handle for beads-probe
static PROBE_CHILD: LazyLock<Mutex<Option<std::process::Child>>> =
    LazyLock::new(|| Mutex::new(None));

// Per-project mutex to prevent concurrent bd/Dolt access.
// bd 0.55 uses embedded Dolt which crashes (SIGSEGV) when two bd processes
// access the same database simultaneously. This serializes all bd calls per project.
static BD_PROJECT_LOCKS: LazyLock<Mutex<HashMap<String, std::sync::Arc<Mutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// Conditional logging macros
macro_rules! log_info {
    ($($arg:tt)*) => {
        if LOGGING_ENABLED.load(std::sync::atomic::Ordering::Relaxed) {
            log::info!($($arg)*);
        }
    };
}

macro_rules! log_warn {
    ($($arg:tt)*) => {
        if LOGGING_ENABLED.load(std::sync::atomic::Ordering::Relaxed) {
            log::warn!($($arg)*);
        }
    };
}

macro_rules! log_error {
    ($($arg:tt)*) => {
        if LOGGING_ENABLED.load(std::sync::atomic::Ordering::Relaxed) {
            log::error!($($arg)*);
        }
    };
}

macro_rules! log_debug {
    ($($arg:tt)*) => {
        if LOGGING_ENABLED.load(std::sync::atomic::Ordering::Relaxed) && VERBOSE_LOGGING.load(std::sync::atomic::Ordering::Relaxed) {
            log::debug!($($arg)*);
        }
    };
}

// ============================================================================
// Update Checker Types
// ============================================================================

#[derive(Debug, Serialize)]
pub struct UpdateInfo {
    #[serde(rename = "currentVersion")]
    pub current_version: String,
    #[serde(rename = "latestVersion")]
    pub latest_version: String,
    #[serde(rename = "hasUpdate")]
    pub has_update: bool,
    #[serde(rename = "releaseUrl")]
    pub release_url: String,
    #[serde(rename = "downloadUrl")]
    pub download_url: Option<String>,
    pub platform: String,
    #[serde(rename = "releaseNotes")]
    pub release_notes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
    #[serde(default)]
    body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BdCliUpdateInfo {
    #[serde(rename = "currentVersion")]
    pub current_version: String,
    #[serde(rename = "latestVersion")]
    pub latest_version: String,
    #[serde(rename = "hasUpdate")]
    pub has_update: bool,
    #[serde(rename = "releaseUrl")]
    pub release_url: String,
}

// ============================================================================
// File Watcher (debounced native fs watcher via notify crate)
// ============================================================================

struct WatcherState {
    debouncer: Option<notify_debouncer_mini::Debouncer<notify::RecommendedWatcher>>,
    watched_path: Option<String>,
    watch_session_id: u64,
    project_emit_state: HashMap<String, Arc<Mutex<ProjectWatcherEmitState>>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            debouncer: None,
            watched_path: None,
            watch_session_id: 0,
            project_emit_state: HashMap::new(),
        }
    }
}

#[derive(Debug)]
struct ProjectWatcherEmitState {
    session_id: u64,
    last_emit: Option<Instant>,
    pending: bool,
    flush_scheduled: bool,
    emitted_batches: u64,
    suppressed_batches: u64,
}

impl ProjectWatcherEmitState {
    fn new(session_id: u64) -> Self {
        Self {
            session_id,
            last_emit: None,
            pending: false,
            flush_scheduled: false,
            emitted_batches: 0,
            suppressed_batches: 0,
        }
    }
}

const WATCHER_DEBOUNCE_INTERVAL_MS: u64 = 1000;
const WATCHER_MIN_EMIT_INTERVAL_MS_DEFAULT: u64 = 2000;

static WATCHER_MIN_EMIT_INTERVAL_MS: LazyLock<u64> = LazyLock::new(|| {
    env::var("WATCHER_MIN_EMIT_INTERVAL_MS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(WATCHER_MIN_EMIT_INTERVAL_MS_DEFAULT)
        .max(250)
});

fn watcher_min_emit_interval() -> Duration {
    Duration::from_millis(*WATCHER_MIN_EMIT_INTERVAL_MS)
}

fn should_process_watcher_event(event: &notify_debouncer_mini::DebouncedEvent) -> bool {
    if !matches!(event.kind, DebouncedEventKind::Any | DebouncedEventKind::AnyContinuous) {
        return false;
    }

    let path = event.path.to_string_lossy().replace('\\', "/").to_lowercase();
    if !path.contains("/.beads/") {
        return false;
    }

    // Ignore high-churn internal files that do not carry issue data.
    !(path.contains("/.beads/.dolt/stats/")
        || path.contains("/.beads/.dolt/tmp/")
        || path.contains("/.beads/.dolt/.tmp/")
        || path.ends_with(".lock")
        || path.ends_with(".tmp")
        || path.ends_with(".swp")
        || path.ends_with('~'))
}

fn emit_beads_changed(app_handle: &tauri::AppHandle, project_path: &str) {
    // Invalidate before notifying: legacy exports can lag behind watcher events.
    if let Ok(mut memo) = POLL_MEMO.lock() {
        memo.remove(project_path);
    }
    if let Err(err) = app_handle.emit(
        "beads-changed",
        BeadsChangedPayload {
            path: project_path.to_string(),
        },
    ) {
        log::error!("[watcher] Failed to emit beads-changed for {}: {:?}", project_path, err);
    }
}

fn schedule_pending_watcher_emit(
    app_handle: tauri::AppHandle,
    project_path: String,
    emit_state: Arc<Mutex<ProjectWatcherEmitState>>,
    session_id: u64,
) {
    std::thread::spawn(move || {
        let min_interval = watcher_min_emit_interval();
        loop {
            let mut should_emit = false;
            let mut counters = None;
            let mut wait_time = Duration::from_millis(50);

            match emit_state.lock() {
                Ok(mut state) => {
                    if state.session_id != session_id || !state.pending {
                        state.flush_scheduled = false;
                        return;
                    }

                    let can_emit_now = state
                        .last_emit
                        .map(|last| last.elapsed() >= min_interval)
                        .unwrap_or(true);

                    if can_emit_now {
                        state.pending = false;
                        state.flush_scheduled = false;
                        state.last_emit = Some(Instant::now());
                        state.emitted_batches += 1;
                        counters = Some((state.emitted_batches, state.suppressed_batches));
                        should_emit = true;
                    } else if let Some(last_emit) = state.last_emit {
                        wait_time = min_interval.saturating_sub(last_emit.elapsed());
                    }
                }
                Err(err) => {
                    log::error!("[watcher] Failed to lock emit state for delayed flush: {}", err);
                    return;
                }
            }

            if should_emit {
                emit_beads_changed(&app_handle, &project_path);
                if let Some((emitted, suppressed)) = counters {
                    log::info!(
                        "[watcher] Delayed coalesced emit for {} (emitted={}, suppressed={})",
                        project_path,
                        emitted,
                        suppressed
                    );
                }
                return;
            }

            std::thread::sleep(wait_time);
        }
    });
}

#[derive(Debug, Clone, Serialize)]
struct BeadsChangedPayload {
    path: String,
}

// ============================================================================
// Types
// ============================================================================

mod gates;
use gates::{Gate, link_gates};

/// Dependency relationship as returned by bd CLI
/// Format: {"issue_id": "...", "depends_on_id": "...", "type": "blocks", "created_at": "...", "created_by": "..."}
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BdRawDependency {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub await_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub await_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout: Option<i64>,
    pub issue_type: Option<String>,
    pub description: Option<String>,
    pub close_reason: Option<String>,
    pub status: Option<String>,
    pub id: Option<String>,
    pub issue_id: Option<String>,
    pub depends_on_id: Option<String>,
    #[serde(rename = "type", alias = "dependency_type")]
    pub dependency_type: Option<String>,
    pub created_at: Option<String>,
    pub created_by: Option<String>,
}

/// Dependent info (for parent-child relationships with full issue info)
/// Some bd versions may return this format instead
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BdRawDependent {
    pub id: Option<String>,
    pub title: Option<String>,
    pub status: Option<String>,
    pub priority: Option<i32>,
    pub issue_type: Option<String>,
    pub dependency_type: Option<String>,
}

/// Keep the UI's text contract for both legacy strings and structured bd metadata.
fn deserialize_issue_metadata<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<serde_json::Value>::deserialize(deserializer)?.map(|value| match value {
        serde_json::Value::String(text) => text,
        structured => structured.to_string(),
    }))
}

/// The project catalog is not a whitelist: preserve every nonblank bd type verbatim.
fn deserialize_issue_type<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let name = String::deserialize(deserializer)
        .map_err(|_| serde::de::Error::custom("issue_type must be a string"))?;
    if name.trim().is_empty() {
        return Err(serde::de::Error::custom("issue_type must not be empty"));
    }
    Ok(name)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BdRawIssue {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub await_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub await_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gates: Option<Vec<Gate>>,
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub status: String,
    pub priority: i32,
    #[serde(deserialize_with = "deserialize_issue_type")]
    pub issue_type: String,
    pub owner: Option<String>,
    pub assignee: Option<String>,
    pub heartbeat_at: Option<String>,
    pub lease_expires_at: Option<String>,
    pub due_at: Option<String>,
    pub defer_until: Option<String>,
    #[serde(default)]
    pub list_incomplete: bool,
    pub labels: Option<Vec<String>>,
    pub created_at: String,
    pub created_by: Option<String>,
    pub updated_at: String,
    pub closed_at: Option<String>,
    pub started_at: Option<String>,
    pub close_reason: Option<String>,
    pub blocked_by: Option<Vec<String>>,
    pub blocks: Option<Vec<String>>,
    pub comments: Option<Vec<BdRawComment>>,
    pub comments_omitted: Option<bool>,
    pub external_ref: Option<String>,
    #[serde(alias = "estimated_minutes")]
    pub estimate: Option<i32>,
    pub design: Option<String>,
    pub acceptance_criteria: Option<String>,
    pub notes: Option<String>,
    pub parent: Option<String>,
    pub dependents: Option<Vec<BdRawDependent>>,
    pub dependencies: Option<Vec<BdRawDependency>>,
    pub dependency_count: Option<i32>,
    pub dependent_count: Option<i32>,
    #[serde(default, deserialize_with = "deserialize_issue_metadata")]
    pub metadata: Option<String>,
    pub spec_id: Option<String>,
    pub comment_count: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BdRawComment {
    pub id: serde_json::Value,
    pub issue_id: Option<String>,
    pub author: String,
    pub text: Option<String>,
    pub content: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Issue {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gates: Option<Vec<Gate>>,
    pub id: String,
    pub title: String,
    pub description: String,
    #[serde(rename = "type")]
    pub issue_type: String,
    pub status: String,
    pub priority: String,
    pub assignee: Option<String>,
    #[serde(rename = "heartbeatAt")]
    pub heartbeat_at: Option<String>,
    #[serde(rename = "dueAt")]
    pub due_at: Option<String>,
    #[serde(rename = "deferUntil")]
    pub defer_until: Option<String>,
    #[serde(rename = "leaseExpiresAt")]
    pub lease_expires_at: Option<String>,
    #[serde(rename = "listIncomplete")]
    pub list_incomplete: bool,
    pub labels: Vec<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "closedAt")]
    pub closed_at: Option<String>,
    #[serde(rename = "startedAt")]
    pub started_at: Option<String>,
    pub comments: Vec<Comment>,
    #[serde(rename = "commentsIncomplete")]
    pub comments_incomplete: bool,
    #[serde(rename = "dependentsIncomplete")]
    pub dependents_incomplete: bool,
    #[serde(rename = "blockedBy")]
    pub blocked_by: Option<Vec<String>>,
    pub blocks: Option<Vec<String>>,
    #[serde(rename = "externalRef")]
    pub external_ref: Option<String>,
    #[serde(rename = "estimateMinutes")]
    pub estimate_minutes: Option<i32>,
    #[serde(rename = "designNotes")]
    pub design_notes: Option<String>,
    #[serde(rename = "acceptanceCriteria")]
    pub acceptance_criteria: Option<String>,
    #[serde(rename = "workingNotes")]
    pub working_notes: Option<String>,
    pub parent: Option<ParentIssue>,
    pub children: Option<Vec<ChildIssue>>,
    pub relations: Option<Vec<Relation>>,
    pub metadata: Option<String>,
    #[serde(rename = "specId")]
    pub spec_id: Option<String>,
    #[serde(rename = "commentCount")]
    pub comment_count: Option<i32>,
    #[serde(rename = "dependencyCount")]
    pub dependency_count: Option<i32>,
    #[serde(rename = "dependentCount")]
    pub dependent_count: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Comment {
    pub id: String,
    pub author: String,
    pub content: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ChildIssue {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ParentIssue {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Relation {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: String,
    #[serde(rename = "relationType")]
    pub relation_type: String,
    pub direction: String, // "dependency" or "dependent"
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CountResult {
    pub count: usize,
    #[serde(rename = "byType")]
    pub by_type: HashMap<String, usize>,
    #[serde(rename = "byPriority")]
    pub by_priority: HashMap<String, usize>,
    #[serde(rename = "lastUpdated")]
    pub last_updated: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DirectoryEntry {
    pub name: String,
    pub path: String,
    #[serde(rename = "isDirectory")]
    pub is_directory: bool,
    #[serde(rename = "hasBeads")]
    pub has_beads: bool,
    #[serde(rename = "usesDolt")]
    pub uses_dolt: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FsListResult {
    #[serde(rename = "currentPath")]
    pub current_path: String,
    #[serde(rename = "hasBeads")]
    pub has_beads: bool,
    #[serde(rename = "usesDolt")]
    pub uses_dolt: bool,
    pub entries: Vec<DirectoryEntry>,
}

// ============================================================================
// bd_statuses response structs
// ============================================================================

#[derive(Debug, Serialize, Deserialize)]
pub struct BdStatus {
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct BdStatusesResponse {
    pub built_in_statuses: Vec<BdStatus>,
    #[serde(default)]
    pub custom_statuses: Vec<BdStatus>,
}

#[derive(Debug, Serialize, Deserialize)]
struct BdIssueType {
    name: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct BdTypesResponse {
    core_types: Vec<BdIssueType>,
    system_types: Vec<BdIssueType>,
    #[serde(default)]
    custom_types: Vec<String>,
}

// ============================================================================
// Options structs for commands
// ============================================================================

#[derive(Debug, Deserialize, Default)]
pub struct ListOptions {
    pub status: Option<Vec<String>>,
    #[serde(rename = "type")]
    pub issue_type: Option<Vec<String>>,
    pub priority: Option<Vec<String>>,
    pub assignee: Option<String>,
    #[serde(rename = "includeAll")]
    pub include_all: Option<bool>,
    pub cwd: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
pub struct CwdOptions {
    pub cwd: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreatePayload {
    pub title: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub issue_type: Option<String>,
    pub priority: Option<String>,
    pub assignee: Option<String>,
    pub labels: Option<Vec<String>>,
    #[serde(rename = "externalRef")]
    pub external_ref: Option<String>,
    #[serde(rename = "estimateMinutes")]
    pub estimate_minutes: Option<i32>,
    #[serde(rename = "designNotes")]
    pub design_notes: Option<String>,
    #[serde(rename = "acceptanceCriteria")]
    pub acceptance_criteria: Option<String>,
    #[serde(rename = "workingNotes")]
    pub working_notes: Option<String>,
    pub parent: Option<String>, // Parent epic ID for hierarchical child
    #[serde(rename = "specId")]
    pub spec_id: Option<String>,
    pub cwd: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePayload {
    #[serde(rename = "expectedClaim")]
    pub expected_claim: Option<ExpectedClaim>,
    pub title: Option<String>,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub issue_type: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
    pub assignee: Option<String>,
    pub labels: Option<Vec<String>>,
    #[serde(rename = "externalRef")]
    pub external_ref: Option<String>,
    #[serde(rename = "estimateMinutes")]
    pub estimate_minutes: Option<i32>,
    #[serde(rename = "designNotes")]
    pub design_notes: Option<String>,
    #[serde(rename = "acceptanceCriteria")]
    pub acceptance_criteria: Option<String>,
    #[serde(rename = "workingNotes")]
    pub working_notes: Option<String>,
    pub parent: Option<String>, // Some("") to detach, Some("id") to attach
    pub metadata: Option<String>,
    #[serde(rename = "specId")]
    pub spec_id: Option<String>,
    pub cwd: Option<String>,
}

// ============================================================================
// Helpers
// ============================================================================

fn priority_to_string(priority: i32) -> String {
    let p = if (0..=4).contains(&priority) { priority } else { 3 };
    format!("p{}", p)
}

fn priority_to_number(priority: &str) -> String {
    if let Some(caps) = priority.strip_prefix('p') {
        if caps.len() == 1 && caps.chars().next().unwrap_or('x').is_ascii_digit() {
            return caps.to_string();
        }
    }
    "3".to_string()
}

fn normalize_issue_status(status: &str) -> String {
    if status.is_empty() {
        "open".to_string()
    } else {
        status.to_string()
    }
}

/// True when `id` is a non-empty bead id without relationship-type prefixes.
/// Rejects empty strings and values containing `:` (e.g. `discovered-from:…`).
fn is_well_formed_issue_id(id: &str) -> bool {
    !id.is_empty() && !id.contains(':')
}

/// bd omits empty arrays with a zero count. Without either field the size is unknown.
fn collection_incomplete<T>(items: Option<&[T]>, count: Option<i32>) -> bool {
    match items {
        Some(items) => count.is_some_and(|n| n > items.len() as i32),
        None => count != Some(0),
    }
}

fn transform_issue(raw: BdRawIssue) -> Issue {
    // Parent info - dependencies array now contains relationship info, not full issue details
    // For now, we just use the parent ID if available
    let parent = raw.parent.as_ref().map(|parent_id| {
        ParentIssue {
            id: parent_id.clone(),
            title: String::new(), // Not available in dependency format
            status: "open".to_string(),
            priority: "p3".to_string(),
        }
    });

    // Extract children from dependents array (with dependency_type: "parent-child")
    let children: Option<Vec<ChildIssue>> = raw.dependents.as_ref().map(|deps| {
        deps.iter()
            .filter(|d| d.dependency_type.as_deref() == Some("parent-child") && d.id.is_some())
            .map(|c| ChildIssue {
                id: c.id.clone().unwrap_or_default(),
                title: c.title.clone().unwrap_or_default(),
                status: normalize_issue_status(&c.status.clone().unwrap_or_else(|| "open".to_string())),
                priority: priority_to_string(c.priority.unwrap_or(3)),
            })
            .collect()
    }).filter(|v: &Vec<ChildIssue>| !v.is_empty());

    // Extract non-blocking relations (everything except "blocks" and "parent-child")
    let structural_types = ["blocks", "parent-child"];
    let mut relations: Vec<Relation> = Vec::new();
    let mut seen_relations: std::collections::HashSet<(String, String)> = std::collections::HashSet::new();

    // From dependencies array (these are issues the current issue depends on)
    if let Some(ref deps) = raw.dependencies {
        for dep in deps {
            if let Some(ref dep_type) = dep.dependency_type {
                if structural_types.contains(&dep_type.as_str()) {
                    continue;
                }
                let id = dep.id.clone().or_else(|| dep.depends_on_id.clone()).unwrap_or_default();
                if id.is_empty() {
                    continue;
                }
                let key = (id.clone(), dep_type.clone());
                if !seen_relations.contains(&key) {
                    seen_relations.insert(key);
                    relations.push(Relation {
                        id,
                        title: String::new(),
                        status: String::new(),
                        priority: String::new(),
                        relation_type: dep_type.clone(),
                        direction: "dependency".to_string(),
                    });
                }
            }
        }
    }

    // From dependents array (these are issues that depend on the current issue — has full metadata)
    if let Some(ref dependents) = raw.dependents {
        for dep in dependents {
            if let Some(ref dep_type) = dep.dependency_type {
                if structural_types.contains(&dep_type.as_str()) {
                    continue;
                }
                let id = dep.id.clone().unwrap_or_default();
                if id.is_empty() {
                    continue;
                }
                let key = (id.clone(), dep_type.clone());
                if seen_relations.contains(&key) {
                    // Replace existing entry from dependencies if this one has more metadata
                    if dep.title.is_some() {
                        if let Some(existing) = relations.iter_mut().find(|r| r.id == id && r.relation_type == *dep_type) {
                            existing.title = dep.title.clone().unwrap_or_default();
                            existing.status = normalize_issue_status(&dep.status.clone().unwrap_or_else(|| "open".to_string()));
                            existing.priority = priority_to_string(dep.priority.unwrap_or(3));
                            existing.direction = "dependent".to_string();
                        }
                    }
                } else {
                    seen_relations.insert(key);
                    relations.push(Relation {
                        id,
                        title: dep.title.clone().unwrap_or_default(),
                        status: normalize_issue_status(&dep.status.clone().unwrap_or_else(|| "open".to_string())),
                        priority: priority_to_string(dep.priority.unwrap_or(3)),
                        relation_type: dep_type.clone(),
                        direction: "dependent".to_string(),
                    });
                }
            }
        }
    }

    // Compute comment_count before consuming raw.comments
    let comment_count = raw.comment_count.or_else(|| {
        raw.comments.as_ref().map(|c| c.len() as i32)
    });

    Issue {
        gates: raw.gates,
        id: raw.id,
        title: raw.title,
        description: raw.description.unwrap_or_default(),
        issue_type: raw.issue_type,
        status: normalize_issue_status(&raw.status),
        priority: priority_to_string(raw.priority),
        assignee: raw.assignee,
        heartbeat_at: raw.heartbeat_at,
        lease_expires_at: raw.lease_expires_at,
        due_at: raw.due_at,
        defer_until: raw.defer_until,
        list_incomplete: raw.list_incomplete,
        labels: raw.labels.unwrap_or_default(),
        created_at: raw.created_at,
        updated_at: raw.updated_at,
        closed_at: raw.closed_at,
        started_at: raw.started_at,
        // Export may have supplied the bodies omitted by list.
        comments_incomplete: (raw.comments_omitted == Some(true) && raw.comments.is_none())
            || collection_incomplete(raw.comments.as_deref(), raw.comment_count),
        dependents_incomplete: collection_incomplete(raw.dependents.as_deref(), raw.dependent_count),
        comments: raw.comments.unwrap_or_default().into_iter().map(|c| {
            Comment {
                id: match c.id {
                    serde_json::Value::Number(n) => n.to_string(),
                    serde_json::Value::String(s) => s,
                    _ => "0".to_string(),
                },
                author: c.author,
                content: c.text.or(c.content).unwrap_or_default(),
                created_at: c.created_at,
            }
        }).collect(),
        blocked_by: {
            // Try raw.blocked_by first (if bd ever populates it directly).
            // Drop malformed ids (empty / containing ':') from raw and dep paths.
            let mut bb: Vec<String> = raw
                .blocked_by
                .unwrap_or_default()
                .into_iter()
                .filter(|id| is_well_formed_issue_id(id))
                .collect();
            // Extract from dependencies array (bd show: objects with dependency_type "blocks" = blockers)
            if let Some(ref deps) = raw.dependencies {
                // bd show format: [{id, dependency_type: "blocks"}] — these block the current issue
                for dep in deps {
                    if let (Some(ref dep_type), Some(ref id)) = (&dep.dependency_type, &dep.id) {
                        if dep_type == "blocks"
                            && is_well_formed_issue_id(id)
                            && !bb.contains(id)
                        {
                            bb.push(id.clone());
                        }
                    }
                    // bd list format: [{issue_id, depends_on_id, type: "blocks"}]
                    if let (Some(ref dep_type), Some(ref depends_on_id), Some(ref _issue_id)) = (&dep.dependency_type, &dep.depends_on_id, &dep.issue_id) {
                        if dep_type == "blocks"
                            && is_well_formed_issue_id(depends_on_id)
                            && !bb.contains(depends_on_id)
                        {
                            bb.push(depends_on_id.clone());
                        }
                    }
                }
            }
            if bb.is_empty() { None } else { Some(bb) }
        },
        blocks: {
            let mut bl: Vec<String> = raw
                .blocks
                .unwrap_or_default()
                .into_iter()
                .filter(|id| is_well_formed_issue_id(id))
                .collect();
            // Extract from dependents array (bd show: objects with dependency_type "blocks" = issues blocked by current)
            // Filter to only "blocks" type — exclude "parent-child" which are children, not dependencies
            if let Some(ref dependents) = raw.dependents {
                for dep in dependents {
                    if let (Some(ref dep_type), Some(ref id)) = (&dep.dependency_type, &dep.id) {
                        if dep_type == "blocks"
                            && is_well_formed_issue_id(id)
                            && !bl.contains(id)
                        {
                            bl.push(id.clone());
                        }
                    }
                }
            }
            if bl.is_empty() { None } else { Some(bl) }
        },
        external_ref: raw.external_ref,
        estimate_minutes: raw.estimate,
        design_notes: raw.design,
        acceptance_criteria: raw.acceptance_criteria,
        working_notes: raw.notes,
        parent,
        children,
        relations: if relations.is_empty() { None } else { Some(relations) },
        metadata: raw.metadata,
        spec_id: raw.spec_id,
        comment_count,
        dependency_count: raw.dependency_count.or_else(|| {
            raw.dependencies.as_ref().map(|d| d.len() as i32)
        }),
        dependent_count: raw.dependent_count.or_else(|| {
            raw.dependents.as_ref().map(|d| d.len() as i32)
        }),
    }
}

/// Do not let tolerant parsing turn a missing required type into a successful partial read.
fn require_issue_type(value: &serde_json::Value, context: &str) -> Result<(), String> {
    if !value["issue_type"].as_str().is_some_and(|name| !name.trim().is_empty()) {
        let id = value["id"].as_str().unwrap_or("unknown");
        return Err(format!("[{context}] Issue {id}: missing or invalid issue_type"));
    }
    Ok(())
}

/// Parse issues with tolerance for other malformed entries, logging failures.
fn parse_issues_tolerant(output: &str, context: &str) -> Result<Vec<BdRawIssue>, String> {
    // First try strict parsing
    if let Ok(issues) = serde_json::from_str::<Vec<BdRawIssue>>(output) {
        return Ok(issues);
    }

    // If strict parsing fails, try tolerant parsing
    log_warn!("[{}] Strict parsing failed, attempting tolerant parsing", context);

    let value: serde_json::Value = serde_json::from_str(output)
        .map_err(|e| {
            log_error!("[{}] JSON is completely invalid: {}", context, e);
            format!("Invalid JSON: {}", e)
        })?;

    let arr = value.as_array().ok_or_else(|| {
        log_error!("[{}] Expected array, got: {:?}", context, value);
        "Expected JSON array".to_string()
    })?;

    let mut issues = Vec::new();
    let mut failed_count = 0;

    for (i, obj) in arr.iter().enumerate() {
        require_issue_type(obj, context)?;
        let obj_str = serde_json::to_string(obj).unwrap_or_default();
        match serde_json::from_str::<BdRawIssue>(&obj_str) {
            Ok(issue) => issues.push(issue),
            Err(e) => {
                failed_count += 1;
                let id = obj.get("id").and_then(|v| v.as_str()).unwrap_or("unknown");
                log_error!("[{}] Skipping issue {} (id={}): {}", context, i, id, e);

                // Log which fields are present/missing
                if let Some(obj_map) = obj.as_object() {
                    let keys: Vec<&str> = obj_map.keys().map(|s| s.as_str()).collect();
                    log_error!("[{}] Issue {} has keys: {:?}", context, i, keys);

                    // Check for common missing required fields
                    let required = ["id", "title", "status", "priority", "issue_type", "created_at", "updated_at"];
                    let missing: Vec<&&str> = required.iter().filter(|k| !keys.contains(*k)).collect();
                    if !missing.is_empty() {
                        log_error!("[{}] Issue {} missing required fields: {:?}", context, i, missing);
                    }
                }
            }
        }
    }

    if failed_count > 0 {
        if issues.is_empty() { return Err(format!("[{context}] No valid issues")); }
        for row in &mut issues { row.list_incomplete = true; }
        log_warn!("[{}] Parsed {} issues, skipped {} malformed entries", context, issues.len(), failed_count);
    }

    Ok(issues)
}

/// Parse JSONL output from `bd export` with tolerance for non-issue records and malformed lines.
///
/// Whitelist approach: accept a record only if `_type` is absent OR `_type == "issue"`.
/// This correctly handles mixed output (e.g. `_type: "memory"`) and is forward-compatible
/// with future bd record types.
fn parse_issues_jsonl_tolerant(output: &str, context: &str) -> Result<Vec<BdRawIssue>, String> {
    if output.trim().is_empty() {
        return Ok(Vec::new());
    }

    let mut issues = Vec::new();
    let mut skipped_non_issue = 0usize;
    let mut skipped_malformed = 0usize;

    for line in output.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // Parse as generic JSON value first to check _type whitelist
        let value: serde_json::Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                skipped_malformed += 1;
                log_warn!("[{}] Malformed JSONL line (skipping): {}", context, e);
                continue;
            }
        };

        // Whitelist: accept if _type absent or _type == "issue"
        let type_field = value.get("_type").and_then(|v| v.as_str());
        match type_field {
            Some(t) if t != "issue" => {
                skipped_non_issue += 1;
                continue;
            }
            _ => {}
        }

        require_issue_type(&value, context)?;
        let id_for_log = value.get("id").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
        match serde_json::from_value::<BdRawIssue>(value) {
            Ok(issue) => issues.push(issue),
            Err(e) => {
                skipped_malformed += 1;
                log_warn!("[{}] Malformed issue record (id={}, skipping): {}", context, id_for_log, e);
            }
        }
    }

    if skipped_non_issue > 0 {
        log_info!("[{}] skipped {} non-issue records", context, skipped_non_issue);
    }
    if skipped_malformed > 0 {
        if issues.is_empty() { return Err(format!("[{context}] No valid issues")); }
        for row in &mut issues { row.list_incomplete = true; }
        log_warn!("[{}] skipped {} malformed lines", context, skipped_malformed);
    }
    log_info!("[{}] parsed {} issues", context, issues.len());

    Ok(issues)
}

/// Apply ListOptions filters to a Vec<BdRawIssue> on the Rust side.
///
/// Used after `bd export` which returns all records without server-side filtering.
/// Mirrors the filter flags that `bd list` would apply server-side.
fn apply_list_filters(issues: Vec<BdRawIssue>, options: &ListOptions) -> Vec<BdRawIssue> {
    issues
        .into_iter()
        .filter(|issue| {
            // Status filter: match any of the given statuses (case-insensitive)
            if let Some(ref statuses) = options.status {
                if !statuses.is_empty() {
                    let issue_status = issue.status.to_lowercase();
                    if !statuses.iter().any(|s| s.to_lowercase() == issue_status) {
                        return false;
                    }
                }
            }

            // Type filter: match any of the given types (case-insensitive)
            if let Some(ref types) = options.issue_type {
                if !types.is_empty() {
                    let issue_type = issue.issue_type.to_lowercase();
                    if !types.iter().any(|t| t.to_lowercase() == issue_type) {
                        return false;
                    }
                }
            }

            // Priority filter: options.priority may be ["P0","p1"] style → normalise to lowercase
            // before calling priority_to_number which expects lowercase "p0" prefix.
            if let Some(ref priorities) = options.priority {
                if !priorities.is_empty() {
                    let wanted_nums: Vec<i32> = priorities
                        .iter()
                        .filter_map(|p| priority_to_number(&p.to_lowercase()).parse::<i32>().ok())
                        .collect();
                    if !wanted_nums.contains(&issue.priority) {
                        return false;
                    }
                }
            }

            // Assignee filter: exact match
            if let Some(ref assignee) = options.assignee {
                if !assignee.is_empty() {
                    match &issue.assignee {
                        Some(a) if a == assignee => {}
                        _ => return false,
                    }
                }
            }

            true
        })
        .collect()
}

fn get_extended_path() -> String {
    let current_path = env::var("PATH").unwrap_or_default();

    #[cfg(target_os = "windows")]
    {
        let userprofile = env::var("USERPROFILE").unwrap_or_default();
        let localappdata = env::var("LOCALAPPDATA").unwrap_or_default();
        let mut extra_paths = vec![
            format!(r"{}\AppData\Local\bin", userprofile),
            format!(r"{}\.local\bin", userprofile),
            format!(r"{}\Programs", localappdata),
        ];
        extra_paths.extend(current_path.split(';').map(String::from));
        extra_paths.join(";")
    }
    #[cfg(not(target_os = "windows"))]
    {
        let home = env::var("HOME").unwrap_or_default();
        let mut extra_paths = vec![
            "/opt/homebrew/bin".to_string(),
            "/usr/local/bin".to_string(),
            "/usr/bin".to_string(),
            "/bin".to_string(),
            format!("{}/.local/bin", home),
            format!("{}/bin", home),
        ];
        extra_paths.extend(current_path.split(':').map(String::from));
        extra_paths.join(":")
    }
}

/// Creates a Command with platform-specific flags.
/// On Windows, sets CREATE_NO_WINDOW to prevent console popups.
fn new_command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

// ============================================================================
// CLI Binary Configuration
// ============================================================================

#[derive(Debug, Serialize, Deserialize)]
struct AppConfig {
    #[serde(default = "default_cli_binary")]
    cli_binary: String,
}

fn default_cli_binary() -> String {
    "bd".into()
}

fn load_config(path: &std::path::Path) -> Result<AppConfig, String> {
    match fs::read(path) {
        Ok(data) => serde_json::from_slice(&data).map_err(|e| format!("Invalid settings.json: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(AppConfig { cli_binary: default_cli_binary() }),
        Err(e) => Err(format!("Cannot read settings.json: {e}")),
    }
}

/// An interrupted write must never erase the old choice and look like a new profile.
fn save_config(path: &std::path::Path, config: &AppConfig) -> Result<(), String> {
    let parent = path.parent().ok_or("Unknown settings directory")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    serde_json::to_writer_pretty(&mut tmp, config).map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

fn is_legacy_client(binary: &str) -> bool {
    let name = binary.trim().rsplit(['/', '\\']).next().unwrap_or_default().to_ascii_lowercase();
    let stem = name.strip_suffix(".exe").unwrap_or(&name);
    ["br", "beads_rust", "beads-rust"].into_iter().any(|base| {
        stem.strip_prefix(base).is_some_and(|suffix| suffix.is_empty() || suffix.starts_with(['-', '_', '.', '@']))
    })
}

fn is_executable(path: &std::path::Path) -> bool {
    let Ok(meta) = path.metadata() else { return false };
    if !meta.is_file() { return false; }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        return meta.permissions().mode() & 0o111 != 0;
    }
    #[cfg(not(unix))]
    true
}

fn find_bd(search: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) { "bd.exe" } else { "bd" };
    env::split_paths(search).filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(exe)).find(|file| is_executable(file))
}

/// Resolve once outside the project. Never let a project-local executable override the probe.
fn validate_bd(binary: &str) -> Result<ActiveBd, String> {
    let path = std::path::Path::new(binary);
    let candidate = if path.is_absolute() && !is_legacy_client(binary) {
        path.to_owned()
    } else if binary == "bd" || binary.eq_ignore_ascii_case("bd.exe") {
        find_bd(&get_extended_path()).ok_or("BD_UNAVAILABLE")?
    } else {
        return Err("BD_UNAVAILABLE".into());
    };
    let resolved = candidate.canonicalize().map_err(|_| "BD_UNAVAILABLE")?;
    let binary = resolved.to_str().ok_or("Invalid bd path")?;
    if is_legacy_client(binary) || !is_executable(&resolved) {
        return Err("BD_UNAVAILABLE".into());
    }
    let probe_dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let start = Instant::now();
    let output = new_command(binary).arg("--version").current_dir(probe_dir.path())
        .env_remove("BEADS_PATH").env_remove("BEADS_DIR").env_remove("BEADS_DB")
        .env("PATH", get_extended_path()).output().map_err(|_| "BD_UNAVAILABLE")?;
    log_info!("[perf:bd_version_probe] first_call_ms={}", start.elapsed().as_millis());
    let version = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    if !output.status.success() || !version.starts_with("bd ") {
        return Err("BD_UNAVAILABLE".into());
    }
    let tuple = parse_bd_version(&version).ok_or("BD_UNAVAILABLE")?;
    Ok(ActiveBd { binary: binary.to_owned(), version, tuple })
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum CliStatus {
    ConfirmationRequired,
    Ready,
}

fn initialize_profile(
    active: &mut Option<ActiveBd>, path: &std::path::Path, confirm_bd: bool,
    validate: impl FnOnce(&str) -> Result<ActiveBd, String>,
) -> Result<CliStatus, String> {
    let mut config = load_config(path)?;
    let saved = config.cli_binary.trim();
    let binary_path = std::path::Path::new(saved);
    let legacy = is_legacy_client(saved) || (binary_path.is_absolute() && binary_path.canonicalize()
        .is_ok_and(|resolved| is_legacy_client(&resolved.to_string_lossy())));
    if legacy {
        if !confirm_bd {
            return Ok(CliStatus::ConfirmationRequired);
        }
        config.cli_binary = default_cli_binary();
    }
    let bd = validate(config.cli_binary.trim())?;
    if legacy {
        save_config(path, &config).map_err(|e| format!("BD_SAVE_FAILED: {e}"))?;
    }
    *active = Some(bd);
    Ok(CliStatus::Ready)
}

#[tauri::command]
async fn initialize_cli(confirm_bd: bool) -> Result<CliStatus, String> {
    let mut active = ACTIVE_BD.lock().unwrap();
    if active.is_some() {
        return Ok(CliStatus::Ready);
    }
    let path = dirs::config_dir().ok_or("Unknown settings directory")?
        .join("com.beads.manager").join("settings.json");
    let status = initialize_profile(&mut active, &path, confirm_bd, validate_bd)?;
    CLI_READY.store(status == CliStatus::Ready, Ordering::Release);
    Ok(status)
}

/// Deny by default, including filesystem, cache, probe and watcher commands.
fn ipc_allowed(command: &str) -> bool {
    matches!(command, "initialize_cli" | "log_frontend")
        || CLI_READY.load(Ordering::Acquire)
}

fn guard_project_ipc(handler: impl Fn(tauri::ipc::Invoke) -> bool) -> impl Fn(tauri::ipc::Invoke) -> bool {
    move |invoke| {
        if !ipc_allowed(invoke.message.command()) {
            invoke.resolver.reject("BD_NOT_INITIALIZED");
            return true;
        }
        handler(invoke)
    }
}

fn get_cli_binary() -> String {
    ACTIVE_BD.lock().unwrap().as_ref().expect("bd initialized before project IPC").binary.clone()
}

fn bd_version_tuple() -> Option<BdVersion> {
    ACTIVE_BD.lock().unwrap().as_ref().map(|bd| bd.tuple)
}

/// Parse a version string into (major, minor, patch).
fn parse_bd_version(version_str: &str) -> Option<(u32, u32, u32)> {
    // Look for a semver-like pattern: digits.digits.digits
    let re_like = version_str
        .split_whitespace()
        .find(|word| word.contains('.') && word.chars().next().map_or(false, |c| c.is_ascii_digit()));

    let version_part = re_like?;
    let parts: Vec<&str> = version_part.split('.').collect();
    if parts.len() >= 3 {
        let major = parts[0].parse::<u32>().ok()?;
        let minor = parts[1].parse::<u32>().ok()?;
        // Patch may have trailing non-numeric chars (e.g. "6-beta")
        let patch_str: String = parts[2].chars().take_while(|c| c.is_ascii_digit()).collect();
        let patch = patch_str.parse::<u32>().ok()?;
        Some((major, minor, patch))
    } else {
        None
    }
}

/// Daemon and JSONL support were removed in bd 0.50.
fn supports_daemon_flag() -> bool {
    matches!(bd_version_tuple(), Some((0, 0..=49, _)))
}

fn uses_jsonl_files() -> bool {
    matches!(bd_version_tuple(), Some((0, 0..=49, _)))
}

/// Earlier versions return incorrect results for `bd list --all`.
fn supports_list_all_flag() -> bool {
    bd_version_tuple().is_some_and(|version| version >= (0, 55, 0))
}

/// Only request full collections on the verified bd show path, never for list.
fn show_detail_flags(info: Option<BdVersion>) -> &'static [&'static str] {
    match info {
        Some((major, minor, patch)) if (major, minor, patch) >= (1, 3, 4) =>
            &["--include-comments", "--include-dependents"],
        _ => &[],
    }
}

/// Verified on bd 1.3.4 and 1.4.0: export omits message even with --include-infra.
fn system_list_flags(info: Option<BdVersion>) -> &'static [&'static str] {
    match info {
        Some((major, minor, patch)) if (major, minor, patch) >= (1, 3, 4) =>
            &["--include-gates", "--include-infra"],
        _ => &[],
    }
}

fn all_issue_args() -> Vec<String> {
    let mut args = vec!["--all".to_string(), "--limit=0".to_string()];
    args.extend(system_list_flags(bd_version_tuple()).iter().map(|s| s.to_string()));
    args
}

/// bd 1.3.x list has counts only. Keep list membership and enrich search text by ID.
fn merge_list_comments(issues: &mut [BdRawIssue], exported: Vec<BdRawIssue>) {
    let mut comments: HashMap<_, _> = exported.into_iter()
        .filter_map(|row| row.comments.map(|comments| (row.id, comments)))
        .collect();
    for issue in issues {
        if issue.comments.is_none() {
            issue.comments = comments.remove(&issue.id);
        }
    }
}

fn should_use_export(info: Option<BdVersion>) -> bool {
    info.is_some_and(|(major, _, _)| major >= 1 && system_list_flags(info).is_empty())
}

/// The --hard flag was removed in bd 0.50.0.
fn supports_delete_hard_flag() -> bool {
    matches!(bd_version_tuple(), Some((0, 0..=49, _)))
}

/// CLI capability only. Project storage must be checked separately.
fn uses_dolt_backend() -> bool {
    bd_version_tuple().is_some_and(|version| version >= (0, 50, 0))
}

/// A server-managed database need not have a local `.dolt` directory.
fn has_dolt_metadata(dir: &std::path::Path) -> bool {
    let Ok(bytes) = fs::read(dir.join("metadata.json")) else { return false };
    let Ok(meta) = serde_json::from_slice::<serde_json::Value>(&bytes) else { return false };
    if meta["backend"] != "dolt" { return false; }
    if meta["dolt_mode"] == "server" && meta["dolt_database"].as_str().is_some_and(|s| !s.trim().is_empty()) {
        return true;
    }
    fs::read_dir(dir.join("dolt")).is_ok_and(|entries| {
        entries.flatten().any(|entry| entry.path().join(".dolt").is_dir())
    })
}

/// Check project storage separately from the CLI version and supported flags.
fn project_uses_dolt(beads_dir: &std::path::Path) -> bool {
    beads_dir.join(".dolt").is_dir()
        || beads_dir.join("embeddeddolt").is_dir()
        || has_dolt_metadata(beads_dir)
}

/// Ensure `.beads/` directory has 0700 permissions (Unix-only).
///
/// bd 1.0.0+ enforces 0700 permissions on the `.beads/` directory and prints a warning to stderr
/// before every command if permissions are not 0700. This function silently fixes the permissions
/// so bd stops warning. Errors are logged as WARN but never crash or block the caller.
///
/// Windows: no-op (POSIX modes don't apply to Windows ACL model).
fn ensure_beads_permissions(beads_dir: &std::path::Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        // Skip symlinks — chmod on a symlink changes the link target, not the link itself.
        // Use metadata() (follows symlinks) to check if it is a real directory we own.
        let meta = match std::fs::metadata(beads_dir) {
            Ok(m) => m,
            Err(e) => {
                log_warn!("[permissions] Cannot stat {:?}: {}", beads_dir, e);
                return;
            }
        };

        let current_mode = meta.permissions().mode() & 0o777;
        if current_mode == 0o700 {
            return;
        }

        let new_perms = std::fs::Permissions::from_mode(0o700);
        match std::fs::set_permissions(beads_dir, new_perms) {
            Ok(()) => {
                log_info!(
                    "[permissions] Set 0700 on {:?} (was {:04o})",
                    beads_dir,
                    current_mode
                );
            }
            Err(e) => {
                log_warn!(
                    "[permissions] Cannot set 0700 on {:?}: {} — bd warnings may appear in logs",
                    beads_dir,
                    e
                );
            }
        }
    }
    // Windows: no-op — POSIX permission bits are not applicable.
    #[cfg(not(unix))]
    let _ = beads_dir;
}

fn bd_failure_reason(stdout: &str, stderr: &str, status: &str) -> String {
    for stream in [stderr, stdout] {
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(stream) {
            let consent = &json["migrate_consent"];
            if let (Some(current), Some(required)) = (
                consent["current_version"].as_u64(), consent["required_version"].as_u64(),
            ) {
                return format!("MIGRATE_CONSENT:{current}:{required}");
            }
        }
    }
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(stdout) {
        // bd 1.4 puts the specific rejection under failed, not in the summary.
        for key in ["/failed/0/error", "/error"] {
            if let Some(reason) = json.pointer(key).and_then(|v| v.as_str()) {
                if !reason.trim().is_empty() {
                    return reason.trim().to_owned();
                }
            }
        }
    }
    if !stderr.trim().is_empty() {
        return stderr.trim().to_owned();
    }
    format!("bd command failed with status: {status}")
}

fn execute_bd(command: &str, args: &[String], cwd: Option<&str>) -> Result<String, String> {
    let output = run_bd(command, args, cwd, || Ok(()))?;
    bd_stdout(output)
}

fn run_bd(command: &str, args: &[String], cwd: Option<&str>, before_spawn: impl FnOnce() -> Result<(), String>) -> Result<std::process::Output, String> {
    let working_dir = cwd
        .map(String::from)
        .or_else(|| env::var("BEADS_PATH").ok())
        .unwrap_or_else(|| {
            env::current_dir()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| ".".to_string())
        });

    // Search, catalog reads and retries can run outside the migration dialog's lifecycle.
    // Do not let a normal bd command implicitly convert a legacy project.
    let beads_dir = poll_beads_dir(&working_dir)?;
    if uses_dolt_backend() && !project_uses_dolt(&beads_dir) {
        return Err("Cannot confirm Dolt storage; check migration before opening the project".into());
    }
    ensure_beads_permissions(&PathBuf::from(&working_dir).join(".beads"));

    // Split command by spaces to handle subcommands like "comments add"
    let mut full_args: Vec<&str> = command.split_whitespace().collect();
    for arg in args {
        full_args.push(arg);
    }
    if supports_daemon_flag() {
        full_args.push("--no-daemon");
    }
    full_args.push("--json");

    let binary = get_cli_binary();
    log_info!("[bd] {} {} | cwd: {}", binary, full_args.join(" "), working_dir);

    // Acquire per-project lock to prevent concurrent Dolt access (causes SIGSEGV).
    let project_lock = {
        let mut locks = BD_PROJECT_LOCKS.lock().unwrap();
        locks.entry(working_dir.clone())
            .or_insert_with(|| std::sync::Arc::new(Mutex::new(())))
            .clone()
    };
    let t_lock = std::time::Instant::now();
    let _guard = project_lock.lock().unwrap();
    let lock_wait_ms = t_lock.elapsed().as_millis();

    let t_spawn = std::time::Instant::now();
    before_spawn()?;
    let output = new_command(&binary)
        .args(&full_args)
        .current_dir(&working_dir)
        .env("PATH", get_extended_path())
        .env("BEADS_PATH", &working_dir)
        .output()
        .map_err(|e| {
            log_error!("[bd] Failed to execute {}: {}", binary, e);
            format!("Failed to execute {}: {}", binary, e)
        })?;
    let spawn_ms = t_spawn.elapsed().as_millis();
    // [perf:execute_bd] JSON parsing is done by callers (e.g. parse_issues_tolerant
    // in bd_poll_data), so we only split lock-wait from subprocess spawn here.
    log_debug!(
        "[perf:execute_bd] op={} lock_wait={}ms spawn={}ms",
        command, lock_wait_ms, spawn_ms
    );

    Ok(output)
}

fn bd_stdout(output: std::process::Output) -> Result<String, String> {
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        log_error!("[bd] Command failed | status: {} | stderr: {}", output.status, stderr);

        // Detect schema migration failure (bd 0.49.4 migration bug)
        if stderr.contains("no such column: spec_id") {
            log_error!("[bd] Schema migration failure detected - database needs repair");
            return Err("SCHEMA_MIGRATION_ERROR: Database schema is incompatible. Please use the repair function to fix this issue.".to_string());
        }

        return Err(bd_failure_reason(
            &String::from_utf8_lossy(&output.stdout),
            &stderr,
            &output.status.to_string(),
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    log_info!("[bd] OK | {} bytes", stdout.len());

    // Log output preview only if verbose mode is enabled
    if VERBOSE_LOGGING.load(Ordering::Relaxed) {
        let preview: String = stdout.chars().take(500).collect();
        log_debug!("[bd] Output: {}", preview);
    }

    Ok(stdout)
}

/// bd resolves redirected reads; local files do not establish the target storage type.
fn has_redirect(dir: &std::path::Path) -> bool {
    dir.join("redirect").is_file()
}

/// bd removed JSONL sync in 0.56; the current `sync` command replicates with a remote.
fn supports_legacy_sync(info: Option<BdVersion>) -> Result<bool, &'static str> {
    match info {
        Some((0, 0..=55, _)) => Ok(true),
        Some(_) => Ok(false),
        _ => Err("SYNC_CLI_UNKNOWN"),
    }
}

/// Only run legacy JSONL sync before reads, with a cooldown per poll cycle.
fn sync_bd_database(cwd: Option<&str>) {
    let working_dir = cwd
        .map(String::from)
        .or_else(|| env::var("BEADS_PATH").ok())
        .unwrap_or_else(|| {
            env::current_dir()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| ".".to_string())
        });

    let beads_dir = std::path::Path::new(&working_dir).join(".beads");
    if has_redirect(&beads_dir) || project_uses_dolt(&beads_dir) || uses_dolt_backend() || supports_legacy_sync(bd_version_tuple()) != Ok(true) {
        log_debug!("[sync] Skipping legacy sync for {}", working_dir);
        return;
    }

    // Check cooldown — skip if synced recently
    {
        let last = LAST_SYNC_TIME.lock().unwrap();
        if let Some(t) = *last {
            if t.elapsed().as_secs() < SYNC_COOLDOWN_SECS {
                log_info!("[sync] Skipping — cooldown active ({:.1}s ago)", t.elapsed().as_secs_f32());
                return;
            }
        }
    }

    log_info!("[sync] Starting bidirectional sync for: {}", working_dir);

    // Run bd sync (bidirectional - exports local changes AND imports remote changes)
    let binary = get_cli_binary();
    let mut sync_args = vec!["sync"];
    if supports_daemon_flag() {
        sync_args.push("--no-daemon");
    }
    match new_command(&binary)
        .args(&sync_args)
        .current_dir(&working_dir)
        .env("PATH", get_extended_path())
        .env("BEADS_PATH", &working_dir)
        .output()
    {
        Ok(output) if output.status.success() => {
            log_info!("[sync] Sync completed successfully");
            // Update cooldown timestamp
            let mut last = LAST_SYNC_TIME.lock().unwrap();
            *last = Some(Instant::now());
        }
        Ok(output) => {
            log_warn!(
                "[sync] {} sync failed: {}",
                binary,
                String::from_utf8_lossy(&output.stderr)
            );
        }
        Err(e) => {
            log_error!("[sync] Failed to run {} sync: {}", binary, e);
        }
    }
}

// ============================================================================
// Tauri Commands
// ============================================================================

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum SyncOutcome {
    Synced,
    Skipped,
}

#[tauri::command]
async fn bd_sync(cwd: Option<String>) -> Result<SyncOutcome, String> {
    let working_dir = poll_project(cwd)?;

    let beads_dir = std::path::Path::new(&working_dir).join(".beads");
    if has_redirect(&beads_dir) {
        return Err("SYNC_REDIRECT_UNAVAILABLE".into());
    }
    if !beads_dir.is_dir() {
        return Err(format!("Unknown Beads project path: {working_dir}"));
    }
    if project_uses_dolt(&beads_dir) || uses_dolt_backend() || !supports_legacy_sync(bd_version_tuple())? {
        log_info!("[bd_sync] Skipping legacy sync for {}", working_dir);
        return Ok(SyncOutcome::Skipped);
    }

    let binary = get_cli_binary();
    log_info!("[bd_sync] Manual sync requested for: {}", working_dir);

    let mut sync_args = vec!["sync"];
    if supports_daemon_flag() {
        sync_args.push("--no-daemon");
    }
    let output = new_command(&binary)
        .args(&sync_args)
        .current_dir(&working_dir)
        .env("PATH", get_extended_path())
        .env("BEADS_PATH", &working_dir)
        .output()
        .map_err(|e| format!("Failed to run {} sync: {}", binary, e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        log_error!("[bd_sync] Sync failed: {}", stderr.trim());
        return Err(format!("Sync failed: {}", stderr.trim()));
    }

    log_info!("[bd_sync] Sync completed successfully");
    // Reset cooldown so subsequent reads pick up the fresh sync
    let mut last = LAST_SYNC_TIME.lock().unwrap();
    *last = Some(Instant::now());
    Ok(SyncOutcome::Synced)
}

#[derive(Debug, serde::Serialize)]
struct RepairResult {
    success: bool,
    message: String,
    backup_path: Option<String>,
}

#[tauri::command]
async fn bd_repair_database(cwd: Option<String>) -> Result<RepairResult, String> {
    let working_dir = cwd
        .or_else(|| env::var("BEADS_PATH").ok())
        .unwrap_or_else(|| {
            env::current_dir()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| ".".to_string())
        });

    log_info!("[bd_repair] Starting database repair for: {}", working_dir);

    let beads_dir = std::path::Path::new(&working_dir).join(".beads");

    // Check if .beads directory exists
    if !beads_dir.exists() {
        return Err("No .beads directory found in this project".to_string());
    }

    // Dolt backend: use `bd doctor --fix --yes`
    if project_uses_dolt(&beads_dir) {
        log_info!("[bd_repair] Using Dolt-based repair strategy (bd >= 0.50.0): bd doctor --fix --yes");
        let binary = get_cli_binary();
        let output = new_command(&binary)
            .args(&["doctor", "--fix", "--yes"])
            .current_dir(&working_dir)
            .env("PATH", get_extended_path())
            .env("BEADS_PATH", &working_dir)
            .output()
            .map_err(|e| format!("Failed to run bd doctor: {}", e))?;

        return if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            log_info!("[bd_repair] Dolt repair successful: {}", stdout.trim());
            Ok(RepairResult {
                success: true,
                message: format!("Database repaired via bd doctor. {}", stdout.trim()),
                backup_path: None,
            })
        } else {
            let stderr = String::from_utf8_lossy(&output.stderr);
            log_error!("[bd_repair] Dolt repair failed: {}", stderr.trim());
            Err(format!("Repair failed: {}", stderr.trim()))
        };
    }

    if uses_dolt_backend() || has_redirect(&beads_dir) {
        return Err("Cannot repair unconfirmed legacy storage with this bd CLI".into());
    }

    // SQLite backend: original repair logic
    let db_path = beads_dir.join("beads.db");
    let jsonl_path = beads_dir.join("issues.jsonl");
    let backup_path = beads_dir.join("beads.db.backup");

    // Check if database exists
    if !db_path.exists() {
        return Ok(RepairResult {
            success: true,
            message: "No database to repair - it will be created on next operation".to_string(),
            backup_path: None,
        });
    }

    // For bd < 0.50.0: require issues.jsonl for repair (db is rebuilt from JSONL)
    if uses_jsonl_files() {
        let jsonl_size = std::fs::metadata(&jsonl_path)
            .map(|m| m.len())
            .unwrap_or(0);

        if !jsonl_path.exists() || jsonl_size == 0 {
            return Err("Cannot repair: issues.jsonl is missing or empty. Your data would be lost.".to_string());
        }
        log_info!("[bd_repair] Using JSONL-based repair strategy (bd < 0.50.0)");
    } else {
        log_info!("[bd_repair] Using repair strategy for unknown version");
    }

    // Create backup of current database
    if let Err(e) = std::fs::copy(&db_path, &backup_path) {
        log_error!("[bd_repair] Failed to create backup: {}", e);
        return Err(format!("Failed to create backup: {}", e));
    }
    log_info!("[bd_repair] Backup created at: {:?}", backup_path);

    // Remove database files
    std::fs::remove_file(&db_path).ok();
    std::fs::remove_file(beads_dir.join("beads.db-shm")).ok();
    std::fs::remove_file(beads_dir.join("beads.db-wal")).ok();
    log_info!("[bd_repair] Removed old database files");

    // Test that bd can now work (it will recreate the database)
    let mut test_args = vec!["list", "--limit=1"];
    if supports_daemon_flag() {
        test_args.push("--no-daemon");
    }
    test_args.push("--json");
    let test_output = new_command(&get_cli_binary())
        .args(&test_args)
        .current_dir(&working_dir)
        .env("PATH", get_extended_path())
        .env("BEADS_PATH", &working_dir)
        .output();

    match test_output {
        Ok(output) if output.status.success() => {
            log_info!("[bd_repair] Repair successful - database recreated");
            Ok(RepairResult {
                success: true,
                message: "Database repaired successfully. Your issues have been restored from the backup file.".to_string(),
                backup_path: Some(backup_path.to_string_lossy().to_string()),
            })
        }
        Ok(output) => {
            let stderr = String::from_utf8_lossy(&output.stderr);
            log_error!("[bd_repair] Repair verification failed: {}", stderr);
            Err(format!("Repair failed during verification: {}", stderr))
        }
        Err(e) => {
            log_error!("[bd_repair] Failed to verify repair: {}", e);
            Err(format!("Failed to verify repair: {}", e))
        }
    }
}

// ============================================================================
// Dolt Migration
// ============================================================================

#[derive(Debug, serde::Serialize)]
struct MigrateResult {
    success: bool,
    message: String,
}

/// Remove orphaned Dolt lock files that block database access.
///
/// Uses `lsof` to check if any process actually holds the lock file open.
/// - If no process has it open → orphaned lock from a crashed/finished bd → safe to remove.
/// - If a process has it open → active agent (Claude Code, Gastown, etc.) → leave it alone.
///
/// This is the only reliable way to distinguish a stale lock from an active one,
/// regardless of timing. bd 0.55+ in embedded Dolt mode leaves noms/LOCK behind
/// after every command, so these accumulate and block subsequent operations.

#[derive(Debug, serde::Serialize)]
struct CleanupResult {
    removed: Vec<String>,
}

/// Stale lock cleanup — currently a no-op.
///
/// bd 0.55 in embedded Dolt mode leaves lock files (dolt-access.lock, noms/LOCK)
/// after every command. These locks are NOT safe to remove externally:
/// - Removing noms/LOCK causes Dolt SIGSEGV (nil pointer dereference) on next bd call
/// - Removing dolt-access.lock also triggers the same Dolt crash
///
/// This is a bd/Dolt bug that needs to be fixed upstream. The command is kept as a
/// no-op so the frontend call doesn't need to change when a fix becomes available.
#[tauri::command]
async fn bd_cleanup_stale_locks(cwd: Option<String>) -> Result<CleanupResult, String> {
    let _ = cwd; // suppress unused warning
    Ok(CleanupResult { removed: vec![] })
}

/// Legacy storage conversion is distinct from a Dolt schema upgrade.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct MigrationStatus {
    needs_migration: bool,
    reason: String,
}

fn migration_path(cwd: Option<String>) -> Result<PathBuf, String> {
    cwd.map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.join(".beads").is_dir())
        .ok_or_else(|| "Unknown Beads project path".to_string())
}

/// Require positive legacy evidence and reject conflicting or incomplete Dolt storage.
fn legacy_storage(dir: &std::path::Path) -> bool {
    if ["dolt", "embeddeddolt", ".dolt", "redirect"].iter()
        .any(|name| dir.join(name).try_exists().unwrap_or(true)) {
        return false;
    }
    let metadata = dir.join("metadata.json");
    if metadata.try_exists().unwrap_or(true) {
        let Ok(raw) = std::fs::read(metadata) else { return false };
        let Ok(json) = serde_json::from_slice::<serde_json::Value>(&raw) else { return false };
        let sqlite = match json.get("backend") {
            Some(backend) => backend == "sqlite",
            None => json["database"] == "beads.db",
        };
        if !sqlite {
            return false;
        }
    }
    dir.join("beads.db").is_file() || dir.join("issues.jsonl").metadata()
        .is_ok_and(|m| m.is_file() && m.len() > 0)
}

/// Check the installed CLI's actual flags, not just its version, before conversion.
fn migrate_legacy(root: &std::path::Path, binary: &str, apply: bool) -> Result<(), String> {
    if !legacy_storage(&root.join(".beads")) {
        return Err("Cannot confirm legacy SQLite/JSONL storage".into());
    }
    let run = |flag: &str, extra: &[&str]| {
        new_command(binary).args(["migrate", flag]).args(extra)
            .current_dir(root).env("PATH", get_extended_path()).env("BEADS_PATH", root)
            .output().map_err(|e| e.to_string())
    };
    let help = run("--help", &[])?;
    let flags = String::from_utf8_lossy(&help.stdout);
    if !help.status.success() || !["--to-dolt", "--yes"].iter().all(|flag|
        flags.lines().any(|line| line.split_whitespace().next() == Some(*flag))) {
        return Err("bd migrate --to-dolt --yes is not supported".into());
    }
    if apply {
        let output = run("--to-dolt", &["--yes"])?;
        if !output.status.success() {
            return Err(bd_failure_reason(&String::from_utf8_lossy(&output.stdout),
                &String::from_utf8_lossy(&output.stderr), &output.status.to_string()));
        }
    }
    Ok(())
}

#[tauri::command]
async fn bd_check_needs_migration(cwd: Option<String>) -> Result<MigrationStatus, String> {
    let root = migration_path(cwd)?;
    let dir = root.join(".beads");
    if !uses_dolt_backend()
        || has_redirect(&dir) || project_uses_dolt(&dir) {
        return Ok(MigrationStatus { needs_migration: false, reason: "No conversion needed".into() });
    }
    migrate_legacy(&root, &get_cli_binary(), false)?;
    Ok(MigrationStatus { needs_migration: true, reason: "Legacy SQLite/JSONL storage".into() })
}

#[tauri::command]
async fn bd_migrate_to_dolt(cwd: Option<String>) -> Result<MigrateResult, String> {
    let root = migration_path(cwd)?;
    if !uses_dolt_backend() {
        return Err("Cannot confirm bd migration support".into());
    }
    migrate_legacy(&root, &get_cli_binary(), true)?;
    Ok(MigrateResult { success: true, message: "Migration to Dolt completed".into() })
}

// ============================================================================
// Batched Poll Data
// ============================================================================

/// All data needed for a single poll cycle, fetched in one IPC call.
#[derive(Debug, Serialize)]
pub struct PollData {
    /// Live --include-infra list or its revision-validated in-memory copy, never disk warm-up.
    #[serde(rename = "includesInfra")]
    pub includes_infra: bool,
    #[serde(rename = "openIssues")]
    pub open_issues: Vec<Issue>,
    #[serde(rename = "closedIssues")]
    pub closed_issues: Vec<Issue>,
    #[serde(rename = "readyIssues")]
    pub ready_issues: Option<Vec<Issue>>,
    #[serde(rename = "readyError", skip_serializing_if = "Option::is_none")]
    pub ready_error: Option<String>,
}

// ----------------------------------------------------------------------------
// Poll disk cache (stale-while-revalidate for project switch)
// ----------------------------------------------------------------------------

/// Raw snapshot persisted to disk for stale-while-revalidate warm-up.
/// We store raw issues so reads can re-run transform_issue (which may evolve).
#[derive(Debug, Serialize, Deserialize)]
struct PollCacheFile {
    open_issues: Vec<BdRawIssue>,
    closed_issues: Vec<BdRawIssue>,
    // Ignore older snapshots without date fields.
    #[serde(rename = "date_aware_ready_issues")]
    ready_issues: Vec<BdRawIssue>,
}

/// TTL for poll disk cache. Older snapshots are ignored to avoid confusing the user.
const POLL_CACHE_TTL_SECS: u64 = 60 * 60; // 1 hour

/// djb2 hash — mirrors frontend `app/utils/hash.ts::hashPath` so the same project
/// produces the same 8-char hex on both sides (localStorage keys ↔ backend cache files).
/// JS `String.charCodeAt` returns UTF-16 code units, so we iterate `encode_utf16()`
/// here (NOT `bytes()` — that diverges for any non-ASCII character, e.g. Cyrillic
/// home-dir paths). Wrapping i32 arithmetic matches JS 32-bit bitwise semantics;
/// `wrapping_abs` on i32::MIN stays i32::MIN, which casts to 0x80000000 as u32 —
/// same as JS `Math.abs`.
fn hash_path_djb2(path: &str) -> String {
    let mut hash: i32 = 5381;
    for unit in path.encode_utf16() {
        hash = hash.wrapping_shl(5).wrapping_add(hash).wrapping_add(unit as i32);
    }
    format!("{:08x}", hash.wrapping_abs() as u32)
}

/// Return the poll-cache directory inside the OS cache dir. Creates it on demand.
fn poll_cache_dir() -> Option<PathBuf> {
    let base = dirs::cache_dir()?.join("com.beads.manager").join("poll");
    if let Err(e) = fs::create_dir_all(&base) {
        log_warn!("[poll_cache] Failed to create cache dir {:?}: {}", base, e);
        return None;
    }
    Some(base)
}

fn poll_cache_path(project_hash: &str) -> Option<PathBuf> {
    Some(poll_cache_dir()?.join(format!("poll-{}.json", project_hash)))
}

/// Split timing data collected by `read_poll_cache_timed` for perf instrumentation.
#[derive(Default, Clone, Copy)]
struct ReadCacheTimings {
    metadata_ms: u128,
    read_ms: u128,
    parse_ms: u128,
    bytes: usize,
    age_secs: u64,
}

/// Read raw poll snapshot from disk for the given project hash.
/// Returns `(None, timings)` on any early exit; timings fields up to the failure point are populated.
fn read_poll_cache_timed(project_hash: &str) -> (Option<PollCacheFile>, ReadCacheTimings) {
    let mut timings = ReadCacheTimings::default();

    let Some(path) = poll_cache_path(project_hash) else {
        return (None, timings);
    };

    let t0 = std::time::Instant::now();
    let meta = match fs::metadata(&path) {
        Ok(m) => m,
        Err(_) => return (None, timings),
    };
    timings.metadata_ms = t0.elapsed().as_millis();

    let modified = match meta.modified() {
        Ok(m) => m,
        Err(_) => return (None, timings),
    };
    let age = std::time::SystemTime::now().duration_since(modified).unwrap_or_default();
    timings.age_secs = age.as_secs();

    if age.as_secs() > POLL_CACHE_TTL_SECS {
        log_debug!("[poll_cache] Skipping stale cache {:?} (age {}s)", path, age.as_secs());
        return (None, timings);
    }

    let t1 = std::time::Instant::now();
    let bytes = match fs::read(&path) {
        Ok(b) => b,
        Err(_) => return (None, timings),
    };
    timings.read_ms = t1.elapsed().as_millis();
    timings.bytes = bytes.len();

    let t2 = std::time::Instant::now();
    let result = match serde_json::from_slice::<PollCacheFile>(&bytes) {
        Ok(cache) => Some(cache),
        Err(e) => {
            log_warn!("[poll_cache] Failed to parse {:?}: {}", path, e);
            None
        }
    };
    timings.parse_ms = t2.elapsed().as_millis();

    (result, timings)
}

/// Write raw poll snapshot to disk for the given project hash. Errors are logged and swallowed
/// — caching is best-effort and must not break the poll path.
fn write_poll_cache(project_hash: &str, cache: &PollCacheFile) {
    let Some(path) = poll_cache_path(project_hash) else { return };
    let bytes = match serde_json::to_vec(cache) {
        Ok(b) => b,
        Err(e) => {
            log_warn!("[poll_cache] Serialize failed: {}", e);
            return;
        }
    };
    if let Err(e) = fs::write(&path, bytes) {
        log_warn!("[poll_cache] Write failed {:?}: {}", path, e);
    }
}

/// Keep legacy clients' arguments unchanged; the verified bd versions default to 100 rows.
fn ready_args(info: Option<BdVersion>) -> Vec<String> {
    match info {
        Some((major, minor, patch)) if (major, minor, patch) >= (1, 3, 4) =>
            vec!["--limit=0".into()],
        _ => vec![],
    }
}

/// A partial parse would silently change the set of ready IDs.
fn read_ready(cwd: Option<&str>) -> Result<Vec<BdRawIssue>, String> {
    let output = execute_bd("ready", &ready_args(bd_version_tuple()), cwd)?;
    serde_json::from_str(&output).map_err(|e| format!("bd ready: {e}"))
}

/// Ready can wake even a blocked issue, so its result alone cannot identify returns.
fn has_elapsed_deferral(rows: &[BdRawIssue], now: chrono::DateTime<chrono::Utc>) -> bool {
    rows.iter().any(|row| row.status == "deferred" && row.defer_until.as_deref()
        .and_then(|at| chrono::DateTime::parse_from_rfc3339(at).ok())
        .is_some_and(|at| at <= now))
}

fn read_poll_list(
    cwd_ref: Option<&str>, spawn_ms: &mut u128, parse_ms: &mut u128,
) -> Result<(Vec<BdRawIssue>, Vec<BdRawIssue>, bool), String> {
    let mut includes_infra = false;
    let (raw_open, raw_closed) = if supports_list_all_flag() {
        let t_spawn = std::time::Instant::now();
        let args = all_issue_args();
        includes_infra = args.iter().any(|arg| arg == "--include-infra");
        let all_output = execute_bd("list", &args, cwd_ref)?;
        *spawn_ms += t_spawn.elapsed().as_millis();

        let t_parse = std::time::Instant::now();
        let mut raw_all = parse_issues_tolerant(&all_output, "bd_poll_data_all")?;
        if includes_infra { link_gates(&mut raw_all); }
        // Partition: "closed" AND "tombstone" go to closed bucket; everything else is open.
        let (open, closed): (Vec<_>, Vec<_>) = raw_all.into_iter()
            .partition(|issue: &BdRawIssue| {
                issue.status != "closed" && issue.status != "tombstone"
            });
        *parse_ms += t_parse.elapsed().as_millis();

        (open, closed)
    } else {
        // --- Fallback path (old bd / no --all flag) ---
        // Two spawns for list (open + closed), one for ready.
        let t_spawn = std::time::Instant::now();
        let open_output   = execute_bd("list", &["--limit=0".to_string()], cwd_ref)?;
        let closed_output = execute_bd("list", &["--status=closed".to_string(), "--limit=0".to_string()], cwd_ref)?;
        *spawn_ms += t_spawn.elapsed().as_millis();

        let t_parse = std::time::Instant::now();
        let open  = parse_issues_tolerant(&open_output,   "bd_poll_data_open")?;
        let closed = parse_issues_tolerant(&closed_output, "bd_poll_data_closed")?;
        *parse_ms += t_parse.elapsed().as_millis();

        (open, closed)
    };
    Ok((raw_open, raw_closed, includes_infra))
}

/// Batched poll: sync once, then run list and ready sequentially.
///
/// POLL_MEMO: if the database hasn't changed since the last poll AND the entry hasn't
/// expired (TTL 60s), returns the cached result with 0 bd spawns.
#[tauri::command(rename_all = "camelCase")]
async fn bd_poll_data(cwd: Option<String>, fresh: Option<bool>) -> Result<PollData, String> {
    poll_data(cwd, fresh.unwrap_or(false)).await
}

async fn poll_data(cwd: Option<String>, fresh: bool) -> Result<PollData, String> {
    log_info!("[bd_poll_data] Batched poll starting");

    let t_total = std::time::Instant::now();
    let path_error = |reason: String| {
        log_warn!("[bd_poll_data] {reason}");
        "POLL_PATH_UNAVAILABLE".to_string()
    };
    let working_dir = poll_project(cwd).map_err(path_error)?;
    let cwd_ref = Some(working_dir.as_str());
    let revision = poll_revision(&working_dir).map_err(path_error)?;

    // ---------------------------------------------------------------------------
    // POLL_MEMO check — return cached result if revision unchanged and TTL valid
    // ---------------------------------------------------------------------------
    {
        let memo = POLL_MEMO.lock().unwrap();
        if let Some(entry) = memo.get(&working_dir).filter(|_| !fresh) {
            let unchanged = revision.as_ref() == Some(&entry.revision);
            let age_secs = entry.captured_at.elapsed().as_secs();
            let ttl_ok = age_secs < POLL_MEMO_TTL_SECS;

            log_debug!(
                "[perf:poll_memo] hit={} unchanged={} age_secs={} ttl_ok={}",
                unchanged && ttl_ok, unchanged, age_secs, ttl_ok
            );

            if unchanged && ttl_ok {
                // Cache hit — serve from memory, zero bd spawns
                let includes_infra = entry.includes_infra;
                let raw_open  = entry.raw_open.clone();
                let raw_closed = entry.raw_closed.clone();
                let raw_ready  = entry.raw_ready.clone();
                drop(memo); // release lock before transform
                if let Some(revision) = revision {
                    LAST_POLL_REVISION.lock().unwrap().insert(working_dir.clone(), revision);
                }

                let issues_count = raw_open.len() + raw_closed.len() + raw_ready.len();
                let t_transform = std::time::Instant::now();
                let ready_count = raw_ready.len();
                let result = PollData {
                    includes_infra,
                    open_issues:   raw_open.into_iter().map(transform_issue).collect(),
                    closed_issues: raw_closed.into_iter().map(transform_issue).collect(),
                    ready_issues: Some(raw_ready.into_iter().map(transform_issue).collect()),
                    ready_error: None,
                };
                let transform_ms = t_transform.elapsed().as_millis();
                let total_ms = t_total.elapsed().as_millis();

                log_debug!(
                    "[perf:bd_poll_data] memo_hit=true transform={}ms total={}ms issues={}",
                    transform_ms, total_ms, issues_count
                );
                log_info!(
                    "[bd_poll_data] memo hit — {} open, {} closed, {} ready in {}ms",
                    result.open_issues.len(), result.closed_issues.len(),
                    ready_count, total_ms
                );
                return Ok(result);
            }
        }
        // Drop memo lock before doing expensive bd spawns
    }

    // ---------------------------------------------------------------------------
    // Cache miss — fetch from bd CLI
    // ---------------------------------------------------------------------------

    // Single sync for the entire poll cycle
    let t_sync = std::time::Instant::now();
    sync_bd_database(cwd_ref);
    let sync_ms = t_sync.elapsed().as_millis();

    // [perf] Measure subprocess spawn time separately from JSON parsing.
    let mut spawn_ms: u128 = 0;
    let mut parse_ms: u128 = 0;

    let list = |spawn_ms: &mut u128, parse_ms: &mut u128| {
        let rows = read_poll_list(cwd_ref, spawn_ms, parse_ms)?;
        // A cold list can rewrite the Embedded manifest. Acknowledge the entry
        // revision before waiting for Ready, not a concurrent external change.
        if let Some(revision) = &revision {
            LAST_POLL_REVISION.lock().unwrap().insert(working_dir.clone(), revision.clone());
        }
        Ok::<_, String>(rows)
    };
    // Forced refreshes include scheduled wakes: read the list only after Ready.
    let initial = if fresh { None } else { Some(list(&mut spawn_ms, &mut parse_ms)?) };
    let t_ready = std::time::Instant::now();
    let ready_result = read_ready(cwd_ref);
    spawn_ms += t_ready.elapsed().as_millis();
    let (raw_open, raw_closed, includes_infra) = match initial {
        Some(rows) if ready_result.is_err() || !has_elapsed_deferral(&rows.0, chrono::Utc::now()) => rows,
        _ => list(&mut spawn_ms, &mut parse_ms)?,
    };
    let raw_ready = match ready_result {
        Ok(ready) => ready,
        // Keep the list available but never cache a failed readiness query as an empty result.
        Err(error) => return Ok(PollData {
            includes_infra,
            open_issues: raw_open.into_iter().map(transform_issue).collect(),
            closed_issues: raw_closed.into_iter().map(transform_issue).collect(),
            ready_issues: None,
            ready_error: Some(error),
        }),
    };

    log_info!("[bd_poll_data] Batched poll done: {} open, {} closed, {} ready",
        raw_open.len(), raw_closed.len(), raw_ready.len());

    if let Some(revision) = revision {
        let mut memo = POLL_MEMO.lock().unwrap();
        memo.insert(working_dir.clone(), PollCacheEntry {
            revision,
            includes_infra,
            raw_open: raw_open.clone(),
            raw_closed: raw_closed.clone(),
            raw_ready: raw_ready.clone(),
            captured_at: std::time::Instant::now(),
        });
    }

    // ---------------------------------------------------------------------------
    // Fire-and-forget: persist raw snapshot for stale-while-revalidate warm-up
    // ---------------------------------------------------------------------------
    {
        let project_hash = hash_path_djb2(&working_dir);
        let snapshot = PollCacheFile {
            open_issues: raw_open.clone(),
            closed_issues: raw_closed.clone(),
            ready_issues: raw_ready.clone(),
        };
        std::thread::spawn(move || {
            write_poll_cache(&project_hash, &snapshot);
        });
    }

    // ---------------------------------------------------------------------------
    // Transform phase: BdRawIssue → Issue
    // ---------------------------------------------------------------------------
    let issues_count = raw_open.len() + raw_closed.len() + raw_ready.len();
    let t_transform = std::time::Instant::now();
    let result = PollData {
        includes_infra,
        open_issues:   raw_open.into_iter().map(transform_issue).collect(),
        closed_issues: raw_closed.into_iter().map(transform_issue).collect(),
        ready_issues: Some(raw_ready.into_iter().map(transform_issue).collect()),
        ready_error: None,
    };
    let transform_ms = t_transform.elapsed().as_millis();
    let total_ms = t_total.elapsed().as_millis();

    log_debug!(
        "[perf:bd_poll_data] memo_hit=false sync={}ms spawn={}ms parse={}ms transform={}ms total={}ms issues={}",
        sync_ms, spawn_ms, parse_ms, transform_ms, total_ms, issues_count
    );

    // [perf] Dolt cold-start: log once per project per process lifetime.
    {
        let working_dir_canon = std::fs::canonicalize(&working_dir)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| working_dir.clone());
        let beads_dir_canon = std::path::Path::new(&working_dir_canon).join(".beads");
        if project_uses_dolt(&beads_dir_canon) {
            let mut logged = DOLT_COLDSTART_LOGGED.lock().unwrap();
            if !logged.contains(&working_dir_canon) {
                logged.insert(working_dir_canon.clone());
                log_info!(
                    "[perf:dolt_coldstart] path={} init_ms={}",
                    working_dir_canon, total_ms
                );
            }
        }
    }

    Ok(result)
}

/// Read last-known PollData snapshot from disk (stale-while-revalidate warm-up).
/// Returns `Ok(None)` if the cache is missing or older than TTL (1h).
/// Intended to be called synchronously on project switch to prefill the UI
/// while `bd_poll_data` runs in parallel to produce fresh data.
#[tauri::command]
async fn bd_poll_data_cached(cwd: String) -> Result<Option<PollData>, String> {
    // A snapshot keyed by the selected folder cannot identify a redirect's target.
    if has_redirect(&PathBuf::from(&cwd).join(".beads")) {
        return Ok(None);
    }
    let t_start = std::time::Instant::now();
    let project_hash = hash_path_djb2(&cwd);
    let (cache, timings) = read_poll_cache_timed(&project_hash);
    let total_ms = t_start.elapsed().as_millis();

    log_info!(
        "[perf:bd_poll_data_cached] hash={} total={}ms metadata={}ms read={}ms parse={}ms bytes={} age={}s hit={}",
        project_hash,
        total_ms,
        timings.metadata_ms,
        timings.read_ms,
        timings.parse_ms,
        timings.bytes,
        timings.age_secs,
        cache.is_some()
    );

    let Some(cache) = cache else {
        return Ok(None);
    };
    log_debug!(
        "[bd_poll_data_cached] Serving warm snapshot for {}: {} open, {} closed, {} ready",
        project_hash,
        cache.open_issues.len(),
        cache.closed_issues.len(),
        cache.ready_issues.len()
    );
    Ok(Some(PollData {
        includes_infra: false,
        open_issues: cache.open_issues.into_iter().map(transform_issue).collect(),
        closed_issues: cache.closed_issues.into_iter().map(transform_issue).collect(),
        ready_issues: Some(cache.ready_issues.into_iter().map(transform_issue).collect()),
        ready_error: None,
    }))
}

/// Only a confirmed holder can be used as an assignee filter.
#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "state", rename_all = "lowercase")]
enum MergeSlot {
    Missing,
    Free,
    Held { holder: String },
}

fn parse_merge_slot(output: &str) -> Result<MergeSlot, String> {
    use serde_json::Value;
    let value: Value = serde_json::from_str(output).map_err(|e| e.to_string())?;
    if !value["id"].as_str().is_some_and(|id| id.ends_with("-merge-slot")) {
        return Err("Invalid merge slot ID".into());
    }
    match (value["available"].as_bool(), value.get("holder"), value.get("error")) {
        (Some(false), None, Some(Value::String(e))) if e == "not found" => Ok(MergeSlot::Missing),
        (Some(true), Some(Value::Null), None) => Ok(MergeSlot::Free),
        (Some(false), Some(Value::String(holder)), None) if !holder.trim().is_empty() => {
            Ok(MergeSlot::Held { holder: holder.clone() })
        }
        _ => Err("Invalid merge slot response".into()),
    }
}

#[tauri::command]
async fn bd_merge_slot(cwd: String) -> Result<MergeSlot, String> {
    verify_project_context(&cwd)?;
    parse_merge_slot(&execute_bd("merge-slot check", &[], Some(&cwd))?)
}

fn verify_project_context(cwd: &str) -> Result<PathBuf, String> {
    let expected = poll_beads_dir(cwd)?.canonicalize().map_err(|e| e.to_string())?;
    let context: serde_json::Value = serde_json::from_str(&execute_bd("context", &[], Some(cwd))?)
        .map_err(|e| e.to_string())?;
    let actual = context["beads_dir"].as_str().map(PathBuf::from)
        .filter(|path| path.is_absolute()).and_then(|path| path.canonicalize().ok());
    if actual.as_ref() != Some(&expected) || context.get("error").is_some() {
        return Err("Cannot confirm selected project".into());
    }
    Ok(expected)
}

fn poll_project(cwd: Option<String>) -> Result<String, String> {
    cwd.or_else(|| env::var("BEADS_PATH").ok())
        .filter(|path| std::path::Path::new(path).is_absolute())
        .ok_or_else(|| "Unknown Beads project path".to_string())
}

/// bd resolves relative redirect paths from the project root, not from `.beads`.
/// Keep the selected path as the IPC and memo key; only filesystem reads follow the redirect.
fn poll_beads_dir(project: &str) -> Result<PathBuf, String> {
    let root = std::path::Path::new(project);
    let local = root.join(".beads");
    if !root.is_absolute() || !local.is_dir() {
        return Err(format!("Unknown Beads project path: {project}"));
    }
    if !has_redirect(&local) {
        return Ok(local);
    }
    let redirect = fs::read_to_string(local.join("redirect")).map_err(|e| e.to_string())?;
    let target = root.join(redirect.trim());
    if !target.ends_with(".beads") || !target.is_dir() || has_redirect(&target) {
        return Err(format!("Invalid .beads/redirect in {project}"));
    }
    target.canonicalize().map_err(|e| e.to_string())
}

fn poll_revision(project: &str) -> Result<Option<PollRevision>, String> {
    let dir = poll_beads_dir(project)?;
    let embedded = dir.join("embeddeddolt");
    if embedded.is_dir() && project_uses_dolt(&dir) {
        let metadata = fs::read(dir.join("metadata.json")).map_err(|e| e.to_string())?;
        let config: serde_json::Value = serde_json::from_slice(&metadata).map_err(|e| e.to_string())?;
        if config["dolt_mode"] != "server" {
            let name = config["dolt_database"].as_str()
                .filter(|s| std::path::Path::new(s).file_name() == Some(std::ffi::OsStr::new(s)))
                .ok_or_else(|| format!("Unknown Embedded Dolt database in {project}"))?;
            let manifest = embedded.join(name).join(".dolt/noms/manifest");
            let bytes = fs::read(&manifest).map_err(|e| format!("{}: {e}", manifest.display()))?;
            return Ok(Some(PollRevision::Embedded(manifest, bytes)));
        }
    }
    Ok(get_beads_mtime(&dir).map(PollRevision::Mtime))
}

/// Legacy JSONL, SQLite and non-embedded Dolt projects keep their mtime gate.
fn get_beads_mtime_with_source(beads_dir: &std::path::Path) -> (Option<std::time::SystemTime>, &'static str) {
    let issues_jsonl = beads_dir.join("issues.jsonl");
    if let Ok(meta) = fs::metadata(&issues_jsonl) {
        if let Ok(m) = meta.modified() {
            return (Some(m), "issues_jsonl");
        }
    }

    // Fallback: legacy mtime walk across .beads/ dir and Dolt/SQLite DB files.
    (get_beads_mtime_fallback(beads_dir), "fallback")
}

fn get_beads_mtime(beads_dir: &std::path::Path) -> Option<std::time::SystemTime> {
    get_beads_mtime_with_source(beads_dir).0
}

/// Legacy mtime walk — used as fallback when `.beads/issues.jsonl` is absent.
fn get_beads_mtime_fallback(beads_dir: &std::path::Path) -> Option<std::time::SystemTime> {
    if project_uses_dolt(beads_dir) {
        // Dolt backend: check directory mtimes and manifest files
        let mut times: Vec<std::time::SystemTime> = Vec::new();

        // .beads/ dir mtime
        if let Ok(m) = fs::metadata(beads_dir) {
            if let Ok(t) = m.modified() { times.push(t); }
        }

        // Collect all .dolt/ directories to check:
        // - Legacy layout: .beads/.dolt/
        // - Nested layout (bd 0.52+): .beads/dolt/<name>/.dolt/
        let mut dolt_dirs: Vec<std::path::PathBuf> = Vec::new();

        let legacy_dolt = beads_dir.join(".dolt");
        if legacy_dolt.is_dir() {
            dolt_dirs.push(legacy_dolt);
        }

        let nested_dolt = beads_dir.join("dolt");
        if nested_dolt.is_dir() {
            if let Ok(entries) = std::fs::read_dir(&nested_dolt) {
                for entry in entries.flatten() {
                    let sub_dolt = entry.path().join(".dolt");
                    if sub_dolt.is_dir() {
                        dolt_dirs.push(sub_dolt);
                    }
                }
            }
        }

        // Check mtime of each .dolt/ dir and its manifest files
        for dolt_dir in &dolt_dirs {
            if let Ok(m) = fs::metadata(dolt_dir) {
                if let Ok(t) = m.modified() { times.push(t); }
            }
            for name in &["manifest", "noms/manifest"] {
                let p = dolt_dir.join(name);
                if let Ok(m) = fs::metadata(&p) {
                    if let Ok(t) = m.modified() { times.push(t); }
                }
            }
        }

        // Also check issues.jsonl (Dolt exports to it for git sync)
        let jsonl_path = beads_dir.join("issues.jsonl");
        if let Ok(m) = fs::metadata(&jsonl_path) {
            if let Ok(t) = m.modified() { times.push(t); }
        }

        times.into_iter().max()
    } else {
        // SQLite backend: check db, WAL, and optionally JSONL
        let mut paths = vec![
            beads_dir.join("beads.db"),
            beads_dir.join("beads.db-wal"),
        ];
        if uses_jsonl_files() {
            paths.push(beads_dir.join("issues.jsonl"));
        }
        paths.iter()
            .filter_map(|p| fs::metadata(p).and_then(|m| m.modified()).ok())
            .max()
    }
}

/// Check the same filesystem revision used by the poll memo without running bd.
#[tauri::command]
async fn bd_check_changed(cwd: Option<String>) -> Result<bool, String> {
    let project = poll_project(cwd)?;
    let Some(current) = poll_revision(&project)? else { return Ok(true) };
    let mut last = LAST_POLL_REVISION.lock().unwrap();
    let changed = last.get(&project) != Some(&current);
    // Only a successful poll acknowledges an embedded revision. A check after
    // fetching must not consume a concurrent external write.
    if changed && matches!(current, PollRevision::Mtime(_)) {
        last.insert(project, current);
    }
    Ok(changed)
}

/// Reset the cached revision for a specific project (or all projects).
/// Called from the frontend when switching projects to force a fresh poll.
#[tauri::command]
async fn bd_reset_mtime(cwd: Option<String>) -> Result<(), String> {
    let mut map = LAST_POLL_REVISION.lock().unwrap();
    if let Some(path) = cwd {
        log_info!("[bd_reset_mtime] Resetting mtime for: {}", path);
        map.remove(&path);
    } else {
        log_info!("[bd_reset_mtime] Resetting all cached mtimes");
        map.clear();
    }
    Ok(())
}

#[tauri::command]
async fn bd_list(options: ListOptions) -> Result<Vec<Issue>, String> {
    log_info!("[bd_list] cwd: {:?}", options.cwd);

    // Sync database before reading to ensure data is up-to-date
    sync_bd_database(options.cwd.as_deref());

    let mut args: Vec<String> = Vec::new();

    // --all flag only works correctly on bd >= 0.55; for older versions, fallback to 2 calls
    let use_all = options.include_all.unwrap_or(false);
    if use_all && !supports_list_all_flag() {
        // Fallback: fetch open + closed separately and merge
        log_info!("[bd_list] --all requested but bd < 0.55 — falling back to 2 calls");
        let mut fallback_args = args.clone();
        fallback_args.push("--limit=0".to_string());

        let open_output = execute_bd("list", &fallback_args, options.cwd.as_deref())?;
        let open_issues = parse_issues_tolerant(&open_output, "bd_list_open")?;

        fallback_args.push("--status=closed".to_string());
        let closed_output = execute_bd("list", &fallback_args, options.cwd.as_deref())?;
        let closed_issues = parse_issues_tolerant(&closed_output, "bd_list_closed")?;

        let mut all_issues = open_issues;
        all_issues.extend(closed_issues);
        log_info!("[bd_list] Found {} issues (fallback)", all_issues.len());
        return Ok(all_issues.into_iter().map(transform_issue).collect());
    }

    if use_all {
        args.push("--all".to_string());
    }
    if let Some(ref statuses) = options.status {
        if !statuses.is_empty() {
            args.push(format!("--status={}", statuses.join(",")));
        }
    }
    if let Some(ref types) = options.issue_type {
        if !types.is_empty() {
            args.push(format!("--type={}", types.join(",")));
        }
    }
    if let Some(ref priorities) = options.priority {
        if !priorities.is_empty() {
            let nums: Vec<String> = priorities.iter().map(|p| priority_to_number(&p.to_ascii_lowercase())).collect();
            args.push(format!("--priority={}", nums.join(",")));
        }
    }
    if let Some(ref assignee) = options.assignee {
        args.push(format!("--assignee={}", assignee));
    }

    // Keep the full-field JSONL path for older bd 1.x.
    let client = bd_version_tuple();
    if should_use_export(client) {
        log_info!("[bd_list] using bd export for full fields");
        let output = execute_bd("export", &[], options.cwd.as_deref())?;
        let raw_issues = parse_issues_jsonl_tolerant(&output, "bd_list_export")?;
        let filtered = apply_list_filters(raw_issues, &options);
        log_info!("[bd_list] export path: {} issues after filters", filtered.len());
        return Ok(filtered.into_iter().map(transform_issue).collect());
    }

    // Always disable limit to get all issues (bd defaults to 50)
    args.push("--limit=0".to_string());
    args.extend(system_list_flags(client).iter().map(|s| s.to_string()));
    let list_comments = matches!(client, Some((major, minor, _)) if (major, minor) >= (1, 4));
    if list_comments {
        args.push("--include-comments".to_string());
    }
    let output = execute_bd("list", &args, options.cwd.as_deref())?;

    let mut raw_issues = parse_issues_tolerant(&output, "bd_list")?;
    if !list_comments && !system_list_flags(client).is_empty()
        && raw_issues.iter().any(|row| row.comment_count.unwrap_or(0) > 0)
    {
        let exported = execute_bd("export", &[], options.cwd.as_deref())?;
        merge_list_comments(&mut raw_issues, parse_issues_jsonl_tolerant(&exported, "bd_list_comments")?);
    }

    if use_all && !system_list_flags(client).is_empty() { link_gates(&mut raw_issues); }
    log_info!("[bd_list] list path: Found {} issues", raw_issues.len());
    Ok(raw_issues.into_iter().map(transform_issue).collect())
}

#[tauri::command]
async fn bd_count(options: CwdOptions) -> Result<CountResult, String> {
    // Sync database before reading to ensure data is up-to-date
    sync_bd_database(options.cwd.as_deref());

    // Fetch all issues: single --all call for bd >= 0.55, fallback to 2 calls for older versions
    let raw_issues = if supports_list_all_flag() {
        let all_output = execute_bd("list", &all_issue_args(), options.cwd.as_deref())?;
        parse_issues_tolerant(&all_output, "bd_count_all")?
    } else {
        let open_output = execute_bd("list", &["--limit=0".to_string()], options.cwd.as_deref())?;
        let closed_output = execute_bd("list", &["--status=closed".to_string(), "--limit=0".to_string()], options.cwd.as_deref())?;
        let mut issues = parse_issues_tolerant(&open_output, "bd_count_open")?;
        issues.extend(parse_issues_tolerant(&closed_output, "bd_count_closed")?);
        issues
    };

    let mut by_type: HashMap<String, usize> = HashMap::new();
    by_type.insert("bug".to_string(), 0);
    by_type.insert("task".to_string(), 0);
    by_type.insert("feature".to_string(), 0);
    by_type.insert("epic".to_string(), 0);
    by_type.insert("chore".to_string(), 0);
    by_type.insert("spike".to_string(), 0);
    by_type.insert("story".to_string(), 0);
    by_type.insert("milestone".to_string(), 0);

    let mut by_priority: HashMap<String, usize> = HashMap::new();
    by_priority.insert("p0".to_string(), 0);
    by_priority.insert("p1".to_string(), 0);
    by_priority.insert("p2".to_string(), 0);
    by_priority.insert("p3".to_string(), 0);
    by_priority.insert("p4".to_string(), 0);

    let mut last_updated: Option<String> = None;

    for issue in &raw_issues {
        // Change detection covers every row, but task breakdowns exclude system records.
        if last_updated.is_none() || issue.updated_at > *last_updated.as_ref().unwrap() {
            last_updated = Some(issue.updated_at.clone());
        }
        if matches!(issue.issue_type.as_str(), "message" | "molecule" | "gate" | "event") {
            continue;
        }
        *by_type.entry(issue.issue_type.clone()).or_default() += 1;

        let priority_key = format!("p{}", issue.priority);
        if by_priority.contains_key(&priority_key) {
            *by_priority.get_mut(&priority_key).unwrap() += 1;
        }
    }

    Ok(CountResult {
        count: raw_issues.len(),
        by_type,
        by_priority,
        last_updated,
    })
}

#[tauri::command]
async fn bd_ready(options: CwdOptions) -> Result<Vec<Issue>, String> {
    log_info!("[bd_ready] Called with cwd: {:?}", options.cwd);

    // Sync database before reading to ensure data is up-to-date
    sync_bd_database(options.cwd.as_deref());

    let raw_issues = read_ready(options.cwd.as_deref())?;

    log_info!("[bd_ready] Found {} ready issues", raw_issues.len());
    Ok(raw_issues.into_iter().map(transform_issue).collect())
}

#[tauri::command]
async fn bd_status(options: CwdOptions) -> Result<serde_json::Value, String> {
    let output = execute_bd("status", &[], options.cwd.as_deref())?;

    serde_json::from_str(&output)
        .map_err(|e| format!("Failed to parse status: {}", e))
}

#[tauri::command]
async fn bd_statuses(options: CwdOptions) -> Result<BdStatusesResponse, String> {
    log_info!("[bd_statuses] Called with cwd: {:?}", options.cwd);
    let output = execute_bd("statuses", &[], options.cwd.as_deref())?;

    serde_json::from_str(&output)
        .map_err(|e| format!("Failed to parse statuses: {}", e))
}

#[tauri::command]
async fn bd_types(options: CwdOptions) -> Result<BdTypesResponse, String> {
    let output = execute_bd("types", &[], options.cwd.as_deref())?;
    serde_json::from_str(&output)
        .map_err(|e| format!("Failed to parse issue types: {e}"))
}

/// bd show returns a single object or an array. A malformed issue is not a missing issue.
fn parse_shown_issue(output: &str) -> Result<Option<Issue>, String> {
    let result: serde_json::Value = serde_json::from_str(output)
        .map_err(|e| format!("Failed to parse issue: {e}"))?;
    let issue = match result {
        serde_json::Value::Array(items) => items.into_iter().next(),
        object => Some(object),
    };
    issue.map(serde_json::from_value::<BdRawIssue>).transpose()
        .map(|raw| raw.map(|mut issue| {
            gates::read_shown_gates(&mut issue);
            transform_issue(issue)
        }))
        .map_err(|e| format!("Failed to parse issue: {e}"))
}

#[tauri::command]
async fn bd_show(id: String, options: CwdOptions) -> Result<Option<Issue>, String> {
    log_info!("[bd_show] Called for issue: {} with cwd: {:?}", id, options.cwd);

    // Sync database before reading to ensure data is up-to-date
    sync_bd_database(options.cwd.as_deref());

    let mut args = vec![id.clone()];
    args.extend(show_detail_flags(bd_version_tuple()).iter().map(|s| s.to_string()));
    let output = match execute_bd("show", &args, options.cwd.as_deref()) {
        Ok(output) => output,
        Err(e) => {
            // Handle "not found" errors gracefully (future bd versions may use non-zero exit)
            let err_lower = e.to_lowercase();
            if err_lower.contains("no issue found") || err_lower.contains("not found") {
                log_info!("[bd_show] Issue {} not found (error from bd): {}", id, e);
                return Ok(None);
            }
            return Err(e);
        }
    };

    // Handle empty output (current bd behavior for missing issues: exit 0, empty stdout)
    let trimmed = output.trim();
    if trimmed.is_empty() {
        log_info!("[bd_show] Issue {} not found (empty output from bd)", id);
        return Ok(None);
    }

    let issue = parse_shown_issue(trimmed).map_err(|e| {
        log_error!("[bd_show] Issue {}: {}", id, e);
        format!("Issue {id}: {e}")
    })?;
    log_info!("[bd_show] Issue {} found: {}", id, issue.is_some());
    Ok(issue)
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum DateAction {
    Due { at: String },
    ClearDue,
    Defer { at: String },
    Indefinite,
    Undefer,
}

impl DateAction {
    fn command(&self, id: &str) -> Result<(&'static str, Vec<String>), String> {
        let mut args = vec![id.to_string()];
        let command = match self {
            Self::Due { at } | Self::Defer { at } => {
                let time = chrono::DateTime::parse_from_rfc3339(at).map_err(|e| e.to_string())?;
                if matches!(self, Self::Defer { .. }) {
                    if time <= chrono::Utc::now() { return Err("DEFER_PAST".into()); }
                    args.push(format!("--until={at}"));
                    "defer"
                } else {
                    args.push(format!("--due={at}"));
                    "update"
                }
            }
            Self::ClearDue => {
                args.push("--due=".into());
                "update"
            }
            Self::Indefinite => {
                args.extend(["--status=deferred".into(), "--defer=".into()]);
                "update"
            }
            Self::Undefer => "undefer",
        };
        Ok((command, args))
    }
}

/// Bind warnings to the status, assignment and dates the user actually saw.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DateSnapshot {
    status: String,
    assignee: Option<String>,
    due_at: Option<String>,
    defer_until: Option<String>,
}

#[tauri::command]
async fn bd_issue_date(
    state: tauri::State<'_, Mutex<WatcherState>>,
    cwd: String, id: String, action: DateAction, expected: DateSnapshot,
) -> Result<Issue, String> {
    let (scope, current) = gates::verify(&state, &cwd, &id)?;
    if current.status != expected.status || current.assignee != expected.assignee
        || current.due_at != expected.due_at || current.defer_until != expected.defer_until {
        return Err("DATE_TARGET_CHANGED".into());
    }
    let (command, args) = action.command(&id)?;
    let output = bd_stdout(gates::run(&state, &scope, &cwd, command, &args)?)?;
    parse_shown_issue(&output)?.filter(|row| row.id == id).ok_or_else(|| "DATE_UNCONFIRMED".into())
}

#[tauri::command]
async fn bd_create(payload: CreatePayload) -> Result<Option<Issue>, String> {
    log_info!("[bd_create] Creating issue: {:?}", payload.title);
    let mut args: Vec<String> = vec![payload.title.clone()];

    if let Some(ref desc) = payload.description {
        args.push("--description".to_string());
        args.push(desc.clone());
    }
    if let Some(ref t) = payload.issue_type {
        args.push("--type".to_string());
        args.push(t.clone());
    }
    if let Some(ref p) = payload.priority {
        args.push("--priority".to_string());
        args.push(priority_to_number(p));
    }
    if let Some(ref a) = payload.assignee {
        args.push("--assignee".to_string());
        args.push(a.clone());
    }
    if let Some(ref labels) = payload.labels {
        if !labels.is_empty() {
            args.push("--labels".to_string());
            args.push(labels.join(","));
        }
    }
    if let Some(ref ext) = payload.external_ref {
        args.push("--external-ref".to_string());
        args.push(ext.clone());
    }
    if let Some(est) = payload.estimate_minutes {
        args.push("--estimate".to_string());
        args.push(est.to_string());
    }
    if let Some(ref design) = payload.design_notes {
        args.push("--design".to_string());
        args.push(design.clone());
    }
    if let Some(ref acc) = payload.acceptance_criteria {
        args.push("--acceptance".to_string());
        args.push(acc.clone());
    }
    if let Some(ref notes) = payload.working_notes {
        args.push("--notes".to_string());
        args.push(notes.clone());
    }
    if let Some(ref parent) = payload.parent {
        if !parent.is_empty() {
            args.push("--parent".to_string());
            args.push(parent.clone());
        }
    }
    if let Some(ref spec_id) = payload.spec_id {
        if !spec_id.is_empty() {
            args.push("--spec-id".to_string());
            args.push(spec_id.clone());
        }
    }

    let output = execute_bd("create", &args, payload.cwd.as_deref())?;

    let raw_issue: BdRawIssue = serde_json::from_str(&output)
        .map_err(|e| format!("Failed to parse created issue: {}", e))?;

    Ok(Some(transform_issue(raw_issue)))
}

/// An empty update response requires a successful read of the same issue.
fn confirm_update(
    id: &str,
    output: String,
    expected_title: Option<&str>,
    show: impl FnOnce() -> Result<String, String>,
) -> Result<Issue, String> {
    let needs_show = output.trim().is_empty();
    let output = if needs_show { show()? } else { output };
    let value: serde_json::Value = serde_json::from_str(&output)
        .map_err(|e| format!("Failed to parse updated issue: {e}"))?;
    let issue = match value {
        serde_json::Value::Array(items) => items.into_iter().next().unwrap_or_default(),
        object => object,
    };
    let raw: BdRawIssue = serde_json::from_value(issue)
        .map_err(|e| format!("Could not confirm update of {id}: {e}"))?;
    if raw.id != id {
        return Err(format!("Expected updated issue {id}, got {}", raw.id));
    }
    if needs_show && expected_title.is_some_and(|title| title != raw.title) {
        return Err(format!("bd show did not confirm the updated title of {id}"));
    }
    Ok(transform_issue(raw))
}

/// bd 1.4 rejects empty --notes; never force replacement of existing notes.
fn notes_update_args(notes: &str, client: Option<BdVersion>) -> Result<Vec<String>, String> {
    if notes.is_empty() {
        match client {
            Some((major, minor, _)) if (major, minor) >= (1, 4) => {
                return Ok(vec!["--clear-notes".into()]);
            }
            None => {
                return Err("Cannot clear notes: unknown CLI version".into());
            }
            _ => {}
        }
    }
    Ok(vec!["--notes".into(), notes.into()])
}

/// Bind the entire edit to the ownership checked by the form, including unassigned issues.
#[derive(Debug, Deserialize)]
pub struct ExpectedClaim {
    status: String,
    assignee: String,
}

fn deferral_guards(updates: &UpdatePayload) -> Result<Vec<String>, String> {
    if updates.status.as_deref() != Some("deferred") {
        return Ok(Vec::new());
    }
    let claim = updates.expected_claim.as_ref()
        .filter(|claim| !claim.status.trim().is_empty())
        .ok_or("DEFER_UNVERIFIED")?;
    Ok(vec![format!("--if-status={}", claim.status), format!("--if-assignee={}", claim.assignee)])
}

#[tauri::command]
async fn bd_update(id: String, updates: UpdatePayload) -> Result<Option<Issue>, String> {
    // Always log update calls for debugging (regardless of LOGGING_ENABLED)
    log::info!("[bd_update] Updating issue: {} with cwd: {:?}", id, updates.cwd);
    log::info!("[bd_update] Updates: status={:?}, title={:?}, type={:?}", updates.status, updates.title, updates.issue_type);

    let mut args: Vec<String> = vec![id.clone()];

    if let Some(ref title) = updates.title {
        args.push("--title".to_string());
        args.push(title.clone());
    }
    if let Some(ref desc) = updates.description {
        args.push("--description".to_string());
        args.push(desc.clone());
    }
    if let Some(ref t) = updates.issue_type {
        args.push("--type".to_string());
        args.push(t.clone());
    }
    if let Some(ref s) = updates.status {
        args.push("--status".to_string());
        args.push(s.clone());
    }
    if let Some(ref p) = updates.priority {
        args.push("--priority".to_string());
        args.push(priority_to_number(p));
    }
    if let Some(ref a) = updates.assignee {
        args.push("--assignee".to_string());
        args.push(a.clone());
    }
    if let Some(ref labels) = updates.labels {
        args.push("--set-labels".to_string());
        args.push(labels.join(","));
    }
    if let Some(ref ext) = updates.external_ref {
        args.push("--external-ref".to_string());
        args.push(ext.clone());
    }
    if let Some(est) = updates.estimate_minutes {
        args.push("--estimate".to_string());
        args.push(est.to_string());
    }
    if let Some(ref design) = updates.design_notes {
        args.push("--design".to_string());
        args.push(design.clone());
    }
    if let Some(ref acc) = updates.acceptance_criteria {
        args.push("--acceptance".to_string());
        args.push(acc.clone());
    }
    if let Some(ref notes) = updates.working_notes {
        args.extend(notes_update_args(notes, bd_version_tuple())?);
    }
    if let Some(ref metadata) = updates.metadata {
        args.push("--metadata".to_string());
        args.push(metadata.clone());
    }
    if let Some(ref spec_id) = updates.spec_id {
        args.push("--spec-id".to_string());
        args.push(spec_id.clone());
    }
    if let Some(ref parent) = updates.parent {
        args.push("--parent".to_string());
        args.push(parent.clone());
    }

    // bd checks both guards atomically, closing the race after the form's show.
    args.extend(deferral_guards(&updates)?);
    log::info!("[bd_update] Executing: bd update {}", args.join(" "));
    let result = run_bd("update", &args, updates.cwd.as_deref(), || Ok(()))?;
    if updates.status.as_deref() == Some("deferred") && result.status.code() == Some(13) {
        return Err("DEFER_TARGET_CHANGED".into());
    }
    let output = bd_stdout(result)?;

    log::info!("[bd_update] Raw output: {}", output.chars().take(500).collect::<String>());

    confirm_update(&id, output, updates.title.as_deref(), || {
        execute_bd("show", std::slice::from_ref(&id), updates.cwd.as_deref())
    })
    .map(Some)
}

#[tauri::command]
async fn bd_close(id: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    log_info!("[bd_close] Closing issue: {} with cwd: {:?}", id, options.cwd);

    let output = execute_bd("close", std::slice::from_ref(&id), options.cwd.as_deref())?;

    log_info!("[bd_close] Raw output: {}", output.chars().take(500).collect::<String>());

    let result: serde_json::Value = serde_json::from_str(&output)
        .map_err(|e| {
            log_error!("[bd_close] Failed to parse JSON: {}", e);
            format!("Failed to parse close result: {}", e)
        })?;

    Ok(result)
}

#[tauri::command]
async fn bd_delete(id: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    let mut args = vec![id.clone(), "--force".to_string()];
    if supports_delete_hard_flag() {
        args.push("--hard".to_string());
    }
    log::info!("[bd_delete] Deleting issue: {} with args: {:?}", id, args);
    execute_bd("delete", &args, options.cwd.as_deref())?;

    // Sync after delete to push deletion to remote and prevent resurrection
    sync_bd_database(options.cwd.as_deref());

    // Clean up attachments folder for this issue
    let project_path = options.cwd.as_deref().unwrap_or(".");
    let abs_project_path = if project_path == "." || project_path.is_empty() {
        env::current_dir().ok()
    } else {
        let p = PathBuf::from(project_path);
        if p.is_relative() {
            env::current_dir().ok().map(|cwd| cwd.join(&p))
        } else {
            Some(p)
        }
    };

    if let Some(path) = abs_project_path {
        if let Ok(abs_path) = path.canonicalize() {
            let Ok(att_dir) = resolve_attachment_dir(&abs_path.join(".beads/attachments"), &id) else {
                log_warn!("[bd_delete] Ambiguous attachment path for {id}; leaving files intact");
                return Ok(serde_json::json!({ "success": true, "id": id }));
            };
            if att_dir.exists() && att_dir.is_dir() {
                if let Err(e) = fs::remove_dir_all(&att_dir) {
                    log::warn!("[bd_delete] Failed to remove attachments folder: {}", e);
                } else {
                    log::info!("[bd_delete] Removed attachments folder: {:?}", att_dir);
                }
            }
        }
    }

    Ok(serde_json::json!({ "success": true, "id": id }))
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum HistorySource {
    Events,
    Comments,
    Versions,
}

impl HistorySource {
    fn command(self, id: &str) -> Result<(&'static str, Vec<String>), String> {
        if !is_well_formed_issue_id(id) || id.starts_with('-') || id.contains(char::is_whitespace) || !id.contains('-') {
            return Err("Invalid history issue ID".into());
        }
        Ok(match self {
            Self::Events => ("history", vec![id.into(), "--events".into()]),
            Self::Comments => ("comments", vec![id.into()]),
            Self::Versions => ("history", vec![id.into()]),
        })
    }
}

/// Preserve gaps in the sequence. Never send unrelated snapshots or their full bodies to the UI.
fn history_rows(source: HistorySource, id: &str, output: &str) -> Result<Vec<serde_json::Value>, String> {
    let mut rows: Vec<serde_json::Value> = serde_json::from_str(output).map_err(|e| e.to_string())?;
    for row in &mut rows {
        if matches!(source, HistorySource::Versions) {
            if row["Issue"]["id"] != id {
                *row = serde_json::Value::Null;
            } else if let Some(issue) = row["Issue"].as_object_mut() {
                issue.retain(|key, _| key == "id" || key == "assignee");
            }
        } else if row["issue_id"] != id {
            *row = serde_json::Value::Null;
        }
    }
    Ok(rows)
}

#[tauri::command]
async fn bd_history(id: String, cwd: String, source: HistorySource) -> Result<Vec<serde_json::Value>, String> {
    let (command, args) = source.command(&id)?;
    let output = execute_bd(command, &args, Some(&cwd))?;
    history_rows(source, &id, &output)
}

#[tauri::command]
async fn bd_comments_add(id: String, content: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    let args = vec![id, content];

    execute_bd("comments add", &args, options.cwd.as_deref())?;

    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
async fn bd_dep_add(issue_id: String, blocker_id: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    let args = vec![issue_id, blocker_id];

    execute_bd("dep add", &args, options.cwd.as_deref())?;

    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
async fn bd_dep_remove(issue_id: String, blocker_id: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    let args = vec![issue_id, blocker_id];

    execute_bd("dep remove", &args, options.cwd.as_deref())?;

    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
async fn bd_dep_add_relation(id1: String, id2: String, relation_type: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    let args = vec![id1, id2, "--type".to_string(), relation_type];

    execute_bd("dep add", &args, options.cwd.as_deref())?;

    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
async fn bd_dep_remove_relation(id1: String, id2: String, options: CwdOptions) -> Result<serde_json::Value, String> {
    let args = vec![id1, id2];

    execute_bd("dep remove", &args, options.cwd.as_deref())?;

    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
async fn bd_available_relation_types() -> Vec<serde_json::Value> {
    let types = vec![
        ("relates-to", "Relates To"),
        ("related", "Related"),
        ("discovered-from", "Discovered From"),
        ("duplicates", "Duplicates"),
        ("supersedes", "Supersedes"),
        ("caused-by", "Caused By"),
        ("replies-to", "Replies To"),
        ("tracks", "Tracks"),
        ("until", "Until"),
        ("validates", "Validates"),
    ];

    types.into_iter().map(|(v, l)| serde_json::json!({ "value": v, "label": l })).collect()
}

#[tauri::command]
async fn fs_exists(path: String) -> Result<bool, String> {
    Ok(std::path::Path::new(&path).exists())
}

#[tauri::command]
async fn fs_list(path: Option<String>) -> Result<FsListResult, String> {
    use std::fs;

    let target_path = match path {
        Some(p) if p == "~" => dirs::home_dir().unwrap_or_else(|| PathBuf::from("/")),
        Some(p) => PathBuf::from(p),
        None => dirs::home_dir().unwrap_or_else(|| PathBuf::from("/")),
    };

    let target_path = target_path.canonicalize()
        .map_err(|e| format!("Cannot resolve path: {}", e))?;

    let entries = fs::read_dir(&target_path)
        .map_err(|e| format!("Cannot read directory: {}", e))?;

    let mut directories: Vec<DirectoryEntry> = Vec::new();

    for entry in entries {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };

        let name = entry.file_name().to_string_lossy().to_string();

        // Skip hidden files
        if name.starts_with('.') {
            continue;
        }

        let metadata = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        if metadata.is_dir() {
            let full_path = entry.path();
            let beads_path = full_path.join(".beads");
            let has_beads = beads_path.is_dir();
            let uses_dolt = has_beads && project_uses_dolt(&beads_path);

            directories.push(DirectoryEntry {
                name,
                path: full_path.to_string_lossy().to_string(),
                is_directory: true,
                has_beads,
                uses_dolt,
            });
        }
    }

    // Sort: beads projects first, then alphabetically
    directories.sort_by(|a, b| {
        match (a.has_beads, b.has_beads) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        }
    });

    let current_beads_path = target_path.join(".beads");
    let current_has_beads = current_beads_path.is_dir();
    let current_uses_dolt = current_has_beads && project_uses_dolt(&current_beads_path);

    Ok(FsListResult {
        current_path: target_path.to_string_lossy().to_string(),
        has_beads: current_has_beads,
        uses_dolt: current_uses_dolt,
        entries: directories,
    })
}

// File watcher commands removed - replaced by frontend polling for lower CPU usage

// ============================================================================
// Update Checker
// ============================================================================

const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const GITHUB_RELEASES_URL: &str = "https://api.github.com/repos/Maxpceo/beads-task-issue-tracker/releases/latest";

/// Get a GitHub token from `gh auth token` (if gh CLI is installed and authenticated).
/// Raises the API rate limit from 60/hour (anonymous) to 5,000/hour (authenticated).
fn get_github_token() -> Option<String> {
    // Check GITHUB_TOKEN env var first
    if let Ok(token) = env::var("GITHUB_TOKEN") {
        if !token.is_empty() {
            return Some(token);
        }
    }
    // Fall back to gh CLI
    let output = new_command("gh")
        .args(&["auth", "token"])
        .output()
        .ok()?;
    if output.status.success() {
        let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !token.is_empty() {
            return Some(token);
        }
    }
    None
}

/// Build a reqwest client with GitHub auth if available.
fn github_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("beads-task-issue-tracker")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))
}

/// Add GitHub auth header to a request if a token is available.
fn with_github_auth(req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    match get_github_token() {
        Some(token) => req.bearer_auth(token),
        None => req,
    }
}

fn get_platform_string() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

fn find_platform_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    let suffix = if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            "_macOS-ARM64.dmg"
        } else {
            "_macOS-Intel.dmg"
        }
    } else if cfg!(target_os = "windows") {
        "_Windows.msi"
    } else {
        "_Linux-amd64.AppImage"
    };

    assets.iter().find(|a| a.name.ends_with(suffix))
}

fn compare_versions(current: &str, latest: &str) -> bool {
    // Remove 'v' prefix if present
    let current = current.trim_start_matches('v');
    let latest = latest.trim_start_matches('v');

    let parse_version = |v: &str| -> Vec<u32> {
        v.split('.')
            .filter_map(|s| s.parse::<u32>().ok())
            .collect()
    };

    let current_parts = parse_version(current);
    let latest_parts = parse_version(latest);

    for i in 0..3 {
        let c = current_parts.get(i).copied().unwrap_or(0);
        let l = latest_parts.get(i).copied().unwrap_or(0);
        if l > c {
            return true;
        }
        if c > l {
            return false;
        }
    }
    false
}

#[tauri::command]
async fn check_for_updates() -> Result<UpdateInfo, String> {
    let client = github_client()?;

    let response = with_github_auth(client.get(GITHUB_RELEASES_URL))
        .send()
        .await
        .map_err(|e| format!("Failed to fetch releases: {}", e))?;

    // Handle 404 (no published releases yet)
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateInfo {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            has_update: false,
            release_url: "https://github.com/Maxpceo/beads-task-issue-tracker/releases".to_string(),
            download_url: None,
            platform: get_platform_string().to_string(),
            release_notes: None,
        });
    }

    if !response.status().is_success() {
        return Err(format!("GitHub API returned status: {}", response.status()));
    }

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse release info: {}", e))?;

    let latest_version = release.tag_name.trim_start_matches('v').to_string();
    let has_update = compare_versions(CURRENT_VERSION, &latest_version);

    let download_url = find_platform_asset(&release.assets)
        .map(|a| a.browser_download_url.clone());

    // Fetch CHANGELOG.md via GitHub API (raw.githubusercontent CDN ignores query params for caching)
    let changelog = with_github_auth(
        client
            .get("https://api.github.com/repos/Maxpceo/beads-task-issue-tracker/contents/CHANGELOG.md")
            .header("Accept", "application/vnd.github.raw+json")
    )
        .send()
        .await
        .ok()
        .and_then(|r| if r.status().is_success() { Some(r) } else { None });
    let changelog_text = match changelog {
        Some(r) => r.text().await.ok(),
        None => None,
    };

    Ok(UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version,
        has_update,
        release_url: release.html_url,
        download_url,
        platform: get_platform_string().to_string(),
        release_notes: changelog_text.or(release.body),
    })
}

#[tauri::command]
async fn check_for_updates_demo() -> Result<UpdateInfo, String> {
    let client = github_client()?;

    let response = with_github_auth(client.get(GITHUB_RELEASES_URL))
        .send()
        .await
        .map_err(|e| format!("Failed to fetch releases: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("GitHub API returned status: {}", response.status()));
    }

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse release info: {}", e))?;

    let latest_version = release.tag_name.trim_start_matches('v').to_string();

    let download_url = find_platform_asset(&release.assets)
        .map(|a| a.browser_download_url.clone());

    // Fetch CHANGELOG.md via GitHub API (raw.githubusercontent CDN ignores query params for caching)
    let changelog = with_github_auth(
        client
            .get("https://api.github.com/repos/Maxpceo/beads-task-issue-tracker/contents/CHANGELOG.md")
            .header("Accept", "application/vnd.github.raw+json")
    )
        .send()
        .await
        .ok()
        .and_then(|r| if r.status().is_success() { Some(r) } else { None });
    let changelog_text = match changelog {
        Some(r) => r.text().await.ok(),
        None => None,
    };

    // Demo mode: force has_update = true, fake current version as 0.0.0
    Ok(UpdateInfo {
        current_version: "0.0.0".to_string(),
        latest_version,
        has_update: true,
        release_url: release.html_url,
        download_url,
        platform: get_platform_string().to_string(),
        release_notes: changelog_text.or(release.body),
    })
}

#[tauri::command]
async fn check_bd_cli_update() -> Result<BdCliUpdateInfo, String> {
    let (major, minor, patch) = bd_version_tuple().ok_or("BD_UNAVAILABLE")?;
    let current_version = format!("{major}.{minor}.{patch}");
    let api_url = "https://api.github.com/repos/steveyegge/beads/releases/latest";
    let releases_url = "https://github.com/steveyegge/beads/releases";

    let client = github_client()?;

    let response = with_github_auth(client.get(api_url))
        .send()
        .await
        .map_err(|e| format!("Failed to fetch releases: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("GitHub API returned status: {}", response.status()));
    }

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse release info: {}", e))?;

    let latest_version = release.tag_name.trim_start_matches('v').to_string();
    let has_update = compare_versions(&current_version, &latest_version);

    Ok(BdCliUpdateInfo {
        current_version,
        latest_version,
        has_update,
        release_url: releases_url.to_string(),
    })
}

#[tauri::command]
async fn download_and_install_update(download_url: String) -> Result<String, String> {
    log::info!("[download_update] Starting download from: {}", download_url);

    // Extract filename from URL
    let filename = download_url
        .rsplit('/')
        .next()
        .unwrap_or("update-download")
        .to_string();
    log::info!("[download_update] Target filename: {}", filename);

    // Download the file
    let client = reqwest::Client::builder()
        .user_agent("beads-task-issue-tracker")
        .build()
        .map_err(|e| {
            log::error!("[download_update] Failed to create HTTP client: {}", e);
            format!("Failed to create HTTP client: {}", e)
        })?;

    log::info!("[download_update] Sending GET request...");
    let response = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| {
            log::error!("[download_update] HTTP request failed: {} (url: {})", e, download_url);
            format!("Failed to download update: {}", e)
        })?;

    let status = response.status();
    let final_url = response.url().to_string();
    log::info!("[download_update] Response status: {} (final URL: {})", status, final_url);

    if !status.is_success() {
        log::error!("[download_update] Download failed with status: {} (url: {})", status, final_url);
        return Err(format!("Download failed with status: {}", status));
    }

    log::info!("[download_update] Reading response bytes...");
    let bytes = response
        .bytes()
        .await
        .map_err(|e| {
            log::error!("[download_update] Failed to read response bytes: {}", e);
            format!("Failed to read download bytes: {}", e)
        })?;
    log::info!("[download_update] Downloaded {} bytes", bytes.len());

    // Save to ~/Downloads
    let download_dir = dirs::download_dir()
        .ok_or_else(|| {
            log::error!("[download_update] Could not find Downloads directory");
            "Could not find Downloads directory".to_string()
        })?;

    let dest_path = download_dir.join(&filename);
    log::info!("[download_update] Saving to: {}", dest_path.display());
    fs::write(&dest_path, &bytes)
        .map_err(|e| {
            log::error!("[download_update] Failed to save file to {}: {}", dest_path.display(), e);
            format!("Failed to save file: {}", e)
        })?;

    let dest_str = dest_path.to_string_lossy().to_string();
    log::info!("[download_update] Saved successfully: {} ({} bytes)", dest_str, bytes.len());

    // On macOS, mount the DMG
    #[cfg(target_os = "macos")]
    {
        if filename.ends_with(".dmg") {
            log::info!("[download_update] Mounting DMG: {}", dest_str);
            Command::new("open")
                .arg(&dest_path)
                .spawn()
                .map_err(|e| {
                    log::error!("[download_update] Failed to open DMG: {}", e);
                    format!("Failed to open DMG: {}", e)
                })?;
        }
    }

    // On Windows, launch the MSI installer (UAC prompt is expected)
    #[cfg(target_os = "windows")]
    {
        if filename.ends_with(".msi") || filename.ends_with(".exe") {
            log::info!("[download_update] Launching installer: {}", dest_str);
            new_command("cmd")
                .args(["/C", "start", "", &dest_str])
                .spawn()
                .map_err(|e| {
                    log::error!("[download_update] Failed to launch installer: {}", e);
                    format!("Failed to launch installer: {}", e)
                })?;
        }
    }

    // On Linux, chmod +x the AppImage and launch it
    #[cfg(target_os = "linux")]
    {
        if filename.ends_with(".AppImage") {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = fs::metadata(&dest_path)
                .map_err(|e| format!("Failed to read AppImage permissions: {}", e))?
                .permissions();
            perms.set_mode(0o755);
            fs::set_permissions(&dest_path, perms)
                .map_err(|e| format!("Failed to chmod AppImage: {}", e))?;
            log::info!("[download_update] Launching AppImage: {}", dest_str);
            Command::new(&dest_path)
                .spawn()
                .map_err(|e| {
                    log::error!("[download_update] Failed to launch AppImage: {}", e);
                    format!("Failed to launch AppImage: {}", e)
                })?;
        }
    }

    Ok(dest_str)
}

// ============================================================================
// Debug / Logging Commands
// ============================================================================

fn get_log_path() -> PathBuf {
    // Match tauri-plugin-log's LogDir resolution per platform:
    //   macOS:   ~/Library/Logs/com.beads.manager/
    //   Linux:   ~/.local/share/com.beads.manager/logs/  (XDG_DATA_HOME)
    //   Windows: %APPDATA%/com.beads.manager/logs/
    #[cfg(target_os = "macos")]
    {
        let home = env::var("HOME").unwrap_or_default();
        PathBuf::from(home)
            .join("Library/Logs/com.beads.manager/beads.log")
    }
    #[cfg(target_os = "linux")]
    {
        dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("com.beads.manager")
            .join("logs")
            .join("beads.log")
    }
    #[cfg(target_os = "windows")]
    {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("com.beads.manager")
            .join("logs")
            .join("beads.log")
    }
}

#[tauri::command]
async fn get_logging_enabled() -> bool {
    LOGGING_ENABLED.load(Ordering::Relaxed)
}

#[tauri::command]
async fn set_logging_enabled(enabled: bool) {
    LOGGING_ENABLED.store(enabled, Ordering::Relaxed);
    if enabled {
        log_info!("[debug] Logging enabled");
    }
}

#[tauri::command]
async fn get_verbose_logging() -> bool {
    VERBOSE_LOGGING.load(Ordering::Relaxed)
}

#[tauri::command]
async fn set_verbose_logging(enabled: bool) {
    VERBOSE_LOGGING.store(enabled, Ordering::Relaxed);
    log_info!("[debug] Verbose logging: {}", if enabled { "ON" } else { "OFF" });
}

#[tauri::command]
async fn clear_logs() -> Result<(), String> {
    let log_path = get_log_path();
    if log_path.exists() {
        fs::write(&log_path, "").map_err(|e| format!("Failed to clear logs: {}", e))?;
        log_info!("[debug] Logs cleared");
    }
    Ok(())
}

#[tauri::command]
async fn export_logs() -> Result<String, String> {
    let log_path = get_log_path();
    if !log_path.exists() {
        return Err("No logs to export".to_string());
    }

    // Get export folder: Downloads > Documents > Home
    let export_dir = dirs::download_dir()
        .or_else(dirs::document_dir)
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Could not find a folder to export logs".to_string())?;

    // Generate filename with timestamp
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let export_filename = format!("beads-logs-{}.log", now);
    let export_path = export_dir.join(&export_filename);

    // Copy log file
    fs::copy(&log_path, &export_path)
        .map_err(|e| format!("Failed to export logs: {}", e))?;

    Ok(export_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn read_logs(tail_lines: Option<usize>) -> Result<String, String> {
    let log_path = get_log_path();
    if !log_path.exists() {
        return Ok(String::new());
    }

    let content = fs::read_to_string(&log_path)
        .map_err(|e| format!("Failed to read logs: {}", e))?;

    // If tail_lines is specified, return only the last N lines
    if let Some(n) = tail_lines {
        let lines: Vec<&str> = content.lines().collect();
        let start = if lines.len() > n { lines.len() - n } else { 0 };
        Ok(lines[start..].join("\n"))
    } else {
        Ok(content)
    }
}

#[tauri::command]
async fn get_log_path_string() -> String {
    get_log_path().to_string_lossy().to_string()
}

#[tauri::command]
async fn log_frontend(level: String, message: String) {
    match level.as_str() {
        "error" => log::error!("[frontend] {}", message),
        "warn" => log::warn!("[frontend] {}", message),
        "debug" => {
            if VERBOSE_LOGGING.load(std::sync::atomic::Ordering::Relaxed) {
                log::info!("[frontend] [DEBUG] {}", message);
            }
        }
        _ => log::info!("[frontend] {}", message),
    }
}

#[tauri::command]
async fn get_bd_version() -> Result<String, String> {
    ACTIVE_BD.lock().unwrap().as_ref().map(|bd| bd.version.clone()).ok_or("BD_UNAVAILABLE".into())
}

#[derive(Debug, Serialize)]
struct CompatibilityInfo {
    version: String,
    #[serde(rename = "clientType")]
    client_type: String,
    #[serde(rename = "versionTuple")]
    version_tuple: Option<Vec<u32>>,
    #[serde(rename = "supportsDaemonFlag")]
    supports_daemon_flag: bool,
    #[serde(rename = "usesJsonlFiles")]
    uses_jsonl_files: bool,
    #[serde(rename = "usesDoltBackend")]
    uses_dolt_backend: bool,
    #[serde(rename = "supportsListAllFlag")]
    supports_list_all_flag: bool,
    warnings: Vec<String>,
}

#[tauri::command]
async fn check_bd_compatibility() -> Result<CompatibilityInfo, String> {
    let version = get_bd_version().await?;
    let tuple = bd_version_tuple();
    let mut warnings = Vec::new();
    if matches!(tuple, Some((0, 50.., _))) {
        warnings.push("bd >= 0.50.0 detected: daemon and JSONL systems have been removed".to_string());
    }
    Ok(CompatibilityInfo {
        version,
        client_type: "bd".into(),
        version_tuple: tuple.map(|(a, b, c)| vec![a, b, c]),
        supports_daemon_flag: supports_daemon_flag(),
        uses_jsonl_files: uses_jsonl_files(),
        uses_dolt_backend: uses_dolt_backend(),
        supports_list_all_flag: supports_list_all_flag(),
        warnings,
    })
}

#[tauri::command]
async fn open_image_file(path: String) -> Result<(), String> {
    log_info!("[open_image_file] Opening: {}", path);

    // Security: Only allow image file extensions
    let allowed_extensions = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "tiff", "tif"];
    let path_lower = path.to_lowercase();
    let is_image = allowed_extensions.iter().any(|ext| path_lower.ends_with(&format!(".{}", ext)));

    if !is_image {
        return Err("Only image files are allowed".to_string());
    }

    // Verify file exists
    if !std::path::Path::new(&path).exists() {
        return Err(format!("File not found: {}", path));
    }

    // Security: Canonicalize to resolve symlinks/.. and verify inside .beads/attachments/
    let canonical = std::path::Path::new(&path).canonicalize()
        .map_err(|e| format!("Failed to resolve path: {}", e))?;
    let canonical_str = canonical.to_string_lossy();
    if !canonical_str.contains("/.beads/attachments/") {
        log_warn!("[open_image_file] Refusing to open file outside attachments: {} (resolved: {})", path, canonical_str);
        return Err("Can only open files inside .beads/attachments/".to_string());
    }

    // Use platform-specific command to open file with default application
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        new_command("cmd")
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(|e| format!("Failed to open file: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file: {}", e))?;
    }

    Ok(())
}

#[derive(Debug, Serialize)]
pub struct ImageData {
    pub base64: String,
    pub mime_type: String,
}

#[tauri::command]
async fn read_image_file(path: String) -> Result<ImageData, String> {
    log_info!("[read_image_file] Reading: {}", path);

    // Security: Only allow image file extensions
    let allowed_extensions: &[(&str, &str)] = &[
        ("png", "image/png"),
        ("jpg", "image/jpeg"),
        ("jpeg", "image/jpeg"),
        ("gif", "image/gif"),
        ("webp", "image/webp"),
        ("bmp", "image/bmp"),
        ("svg", "image/svg+xml"),
        ("ico", "image/x-icon"),
        ("tiff", "image/tiff"),
        ("tif", "image/tiff"),
    ];

    let path_lower = path.to_lowercase();
    let mime_type = allowed_extensions
        .iter()
        .find(|(ext, _)| path_lower.ends_with(&format!(".{}", ext)))
        .map(|(_, mime)| *mime);

    let mime_type = match mime_type {
        Some(m) => m.to_string(),
        None => return Err("Only image files are allowed".to_string()),
    };

    // Verify file exists
    if !std::path::Path::new(&path).exists() {
        return Err(format!("File not found: {}", path));
    }

    // Security: Canonicalize to resolve symlinks/.. and verify inside .beads/attachments/
    let canonical = std::path::Path::new(&path).canonicalize()
        .map_err(|e| format!("Failed to resolve path: {}", e))?;
    let canonical_str = canonical.to_string_lossy();
    if !canonical_str.contains("/.beads/attachments/") {
        log_warn!("[read_image_file] Refusing to read file outside attachments: {} (resolved: {})", path, canonical_str);
        return Err("Can only read files inside .beads/attachments/".to_string());
    }

    // Read file and encode as base64
    let data = fs::read(&path).map_err(|e| format!("Failed to read file: {}", e))?;
    let base64 = base64_encode(&data);

    Ok(ImageData { base64, mime_type })
}

fn base64_encode(data: &[u8]) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    let mut result = String::with_capacity(data.len().div_ceil(3) * 4);

    for chunk in data.chunks(3) {
        let mut buf = [0u8; 3];
        buf[..chunk.len()].copy_from_slice(chunk);

        let n = ((buf[0] as u32) << 16) | ((buf[1] as u32) << 8) | (buf[2] as u32);

        result.push(ALPHABET[(n >> 18) as usize & 0x3F] as char);
        result.push(ALPHABET[(n >> 12) as usize & 0x3F] as char);

        if chunk.len() > 1 {
            result.push(ALPHABET[(n >> 6) as usize & 0x3F] as char);
        } else {
            result.push('=');
        }

        if chunk.len() > 2 {
            result.push(ALPHABET[n as usize & 0x3F] as char);
        } else {
            result.push('=');
        }
    }

    result
}

/// Sanitize a filename for safe storage and JSONL compatibility.
/// Converts to kebab-case, strips diacritics, removes unsafe chars.
/// Example: "Screenshot 2026-02-24 à 10.30.png" → "screenshot-2026-02-24-a-10-30.png"
fn sanitize_filename(filename: &str) -> String {
    // Split into stem and extension
    let (stem, ext) = match filename.rfind('.') {
        Some(pos) => (&filename[..pos], &filename[pos..]),
        None => (filename, ""),
    };

    // Strip diacritics by replacing common accented chars, then lowercase + kebab-case
    let mut sanitized = String::with_capacity(stem.len());
    for c in stem.chars() {
        let replacement = match c {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' => "a",
            'è' | 'é' | 'ê' | 'ë' | 'È' | 'É' | 'Ê' | 'Ë' => "e",
            'ì' | 'í' | 'î' | 'ï' | 'Ì' | 'Í' | 'Î' | 'Ï' => "i",
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' => "o",
            'ù' | 'ú' | 'û' | 'ü' | 'Ù' | 'Ú' | 'Û' | 'Ü' => "u",
            'ñ' | 'Ñ' => "n",
            'ç' | 'Ç' => "c",
            'ß' => "ss",
            'æ' | 'Æ' => "ae",
            'œ' | 'Œ' => "oe",
            'ý' | 'ÿ' | 'Ý' => "y",
            'A'..='Z' => { sanitized.push((c as u8 + 32) as char); continue; },
            'a'..='z' | '0'..='9' => { sanitized.push(c); continue; },
            '-' => { sanitized.push('-'); continue; },
            ' ' | '_' | '.' => { sanitized.push('-'); continue; },
            _ => "-",
        };
        sanitized.push_str(replacement);
    }

    // Collapse multiple consecutive dashes and trim
    let mut result = String::with_capacity(sanitized.len());
    let mut prev_dash = false;
    for c in sanitized.chars() {
        if c == '-' {
            if !prev_dash {
                result.push('-');
            }
            prev_dash = true;
        } else {
            result.push(c);
            prev_dash = false;
        }
    }
    let result = result.trim_matches('-');

    let ext_lower = ext.to_lowercase();
    if result.is_empty() {
        format!("file{}", ext_lower)
    } else {
        format!("{}{}", result, ext_lower)
    }
}

// ============================================================================
// Attachment helpers
// ============================================================================

/// Image file extensions supported for attachment preview
const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "tiff", "tif"];

/// Markdown file extensions supported for attachment preview
const MARKDOWN_EXTENSIONS: &[&str] = &["md", "markdown"];

/// Extract the short ID from a full issue ID by stripping the project prefix.
/// e.g. "beads-manager-2qk" → "2qk", "kybio-1pxe" → "1pxe",
///      "kybio-front-nuxt-4-466d" → "466d", "beads-manager-02e.1" → "02e.1"
/// Falls back to the full ID if no prefix separator is found.
fn issue_short_id(full_id: &str) -> &str {
    // The short ID is after the last '-' that isn't followed by another segment
    // containing only digits (which would be part of the prefix like "nuxt-4").
    // Strategy: find the last '-' where everything after it matches [a-z0-9.]+ (the short ID).
    // But "kybio-front-nuxt-4-466d": after last '-' is "466d" ✓
    // "kybio-front-nuxt-4": after last '-' is "4" which could be a short ID or prefix part.
    // Since we only call this with real issue IDs (not project names), the last segment is always the short ID.
    match full_id.rfind('-') {
        Some(pos) => &full_id[pos + 1..],
        None => full_id,
    }
}

/// Until the user confirms migration, reads and writes must use the same legacy folder.
fn resolve_attachment_dir(root: &std::path::Path, id: &str) -> Result<PathBuf, String> {
    let short = issue_short_id(id);
    for component in [id, short] {
        if component.is_empty() || std::path::Path::new(component).file_name() != Some(component.as_ref()) {
            return Err("Invalid attachment issue ID".into());
        }
    }
    let legacy = root.join(id);
    let target = root.join(short);
    if legacy != target && legacy.try_exists().map_err(|e| e.to_string())? {
        if target.try_exists().map_err(|e| e.to_string())? {
            return Err(format!("Conflicting attachment folders: {id} and {short}"));
        }
        return Ok(legacy);
    }
    Ok(target)
}

/// Classify a filename as "image", "markdown", or "other"
fn classify_attachment(filename: &str) -> &'static str {
    let lower = filename.to_lowercase();
    if IMAGE_EXTENSIONS.iter().any(|ext| lower.ends_with(&format!(".{}", ext))) {
        "image"
    } else if MARKDOWN_EXTENSIONS.iter().any(|ext| lower.ends_with(&format!(".{}", ext))) {
        "markdown"
    } else {
        "other"
    }
}

/// Resolve a duplicate filename: image.png → image-1.png → image-2.png
fn resolve_duplicate_filename(dir: &std::path::Path, name: &str) -> String {
    if !dir.join(name).exists() {
        return name.to_string();
    }
    let (stem, ext) = match name.rfind('.') {
        Some(pos) => (&name[..pos], &name[pos..]),
        None => (name, ""),
    };
    for i in 1..1000 {
        let candidate = format!("{}-{}{}", stem, i, ext);
        if !dir.join(&candidate).exists() {
            return candidate;
        }
    }
    // Fallback with timestamp
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("{}-{}{}", stem, ts, ext)
}

// ============================================================================
// Attachment Refs Migration v3 — filesystem-only
// ============================================================================

/// Check if a ref is a "real" external reference (Redmine, GitHub, or other URL/ID).
/// Returns false for att: refs, local file paths, cleared: sentinels.
fn is_real_external_ref(r: &str) -> bool {
    let trimmed = r.trim();
    if trimmed.is_empty() { return false; }
    if trimmed.starts_with("cleared:") { return false; }
    if trimmed.starts_with("att:") { return false; }
    // Local file paths (absolute or relative .beads/)
    if trimmed.starts_with('/') { return false; }
    if trimmed.starts_with(".beads/") { return false; }
    // Anything with path separators inside .beads or attachments is local
    if trimmed.contains("/attachments/") || trimmed.contains("/.beads/") { return false; }
    true
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RefsMigrationStatus {
    needs_migration: bool,
    ref_count: u32,
    folder_count: usize,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct MigrateRefsResult {
    success: bool,
    refs_updated: u32,
}

/// Compute the same changes for the preview and the explicitly confirmed operation.
#[derive(Default)]
struct RefsMigration {
    refs_updated: u32,
    jsonl: String,
    folders: Vec<(PathBuf, PathBuf)>,
}

fn plan_refs_migration(dir: &std::path::Path) -> std::io::Result<RefsMigration> {
    let mut plan = RefsMigration::default();
    let marker = dir.join(".migrated-attachments");
    if marker.try_exists()? {
        if !marker.is_file() { return Err(std::io::Error::other("Invalid attachment migration marker")); }
        return Ok(plan);
    }
    let root = dir.join("attachments");
    if root.try_exists()? {
        for entry in fs::read_dir(&root)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() { continue; }
            let name = entry.file_name().into_string().map_err(|_| std::io::Error::other("Invalid attachment folder name"))?;
            let short = issue_short_id(&name);
            if short != name {
                plan.folders.push((entry.path(), root.join(short)));
            }
        }
    }
    let path = dir.join("issues.jsonl");
    if !path.try_exists()? { return Ok(plan); }
    let mut seen = std::collections::HashSet::new();
    for line in fs::read_to_string(path)?.split_inclusive('\n') {
        if !line.trim().is_empty() {
            let mut issue: serde_json::Value = serde_json::from_str(line)?;
            if let Some(original) = issue["external_ref"].as_str() {
                let mut cleaned = original.split(['\n', '|']).map(str::trim)
                    .filter(|r| is_real_external_ref(r)).collect::<Vec<_>>().join("|");
                if !cleaned.is_empty() && !seen.insert(cleaned.clone()) { cleaned.clear(); }
                if cleaned != original {
                    issue["external_ref"] = cleaned.into();
                    plan.refs_updated += 1;
                    plan.jsonl.push_str(&serde_json::to_string(&issue)?);
                    if line.ends_with('\n') { plan.jsonl.push('\n'); }
                    continue;
                }
            }
        }
        plan.jsonl.push_str(line);
    }
    Ok(plan)
}

#[tauri::command]
async fn check_refs_migration(cwd: Option<String>) -> Result<RefsMigrationStatus, String> {
    let dir = migration_path(cwd)?.join(".beads");
    let plan = if has_redirect(&dir) { RefsMigration::default() } else {
        plan_refs_migration(&dir).map_err(|e| e.to_string())?
    };
    Ok(RefsMigrationStatus {
        needs_migration: plan.refs_updated > 0 || !plan.folders.is_empty(),
        ref_count: plan.refs_updated,
        folder_count: plan.folders.len(),
    })
}

/// Check all rename conflicts before changing any data. Only JSONL is backed up.
fn apply_refs_migration(dir: &std::path::Path) -> std::io::Result<u32> {
    use std::io::{Error, Write};
    let plan = plan_refs_migration(dir)?;
    if plan.refs_updated == 0 && plan.folders.is_empty() {
        return Err(Error::other("No pending attachment migration"));
    }
    let mut targets = std::collections::HashSet::new();
    for (_, target) in &plan.folders {
        if target.try_exists()? || !targets.insert(target) {
            return Err(Error::other(format!("Conflicting attachment folder: {}", target.display())));
        }
    }
    if plan.refs_updated > 0 {
        let path = dir.join("issues.jsonl");
        let mut backup = tempfile::NamedTempFile::new_in(dir)?;
        std::io::copy(&mut fs::File::open(&path)?, &mut backup)?;
        backup.persist_noclobber(dir.join("issues.jsonl.bak-refs-v3-migration"))?;
        let mut output = tempfile::NamedTempFile::new_in(dir)?;
        output.write_all(plan.jsonl.as_bytes())?;
        output.persist(path)?;
    }
    for (from, to) in plan.folders {
        fs::rename(from, to)?;
    }
    fs::File::create_new(dir.join(".migrated-attachments"))?;
    Ok(plan.refs_updated)
}

#[tauri::command]
async fn migrate_attachment_refs(cwd: Option<String>) -> Result<MigrateRefsResult, String> {
    let dir = migration_path(cwd)?.join(".beads");
    if has_redirect(&dir) {
        return Err("Cannot migrate attachment references in a redirected project".into());
    }
    let refs_updated = apply_refs_migration(&dir).map_err(|e| e.to_string())?;
    Ok(MigrateRefsResult { success: true, refs_updated })
}

#[tauri::command]
async fn copy_file_to_attachments(
    project_path: String,
    source_path: String,
    issue_id: String,
) -> Result<String, String> {
    log::info!(
        "[copy_file_to_attachments] project: {}, source: {}, issue: {}",
        project_path,
        source_path,
        issue_id
    );

    // Validate file extension (images + markdown)
    let source_lower = source_path.to_lowercase();
    let is_allowed = IMAGE_EXTENSIONS.iter().chain(MARKDOWN_EXTENSIONS.iter())
        .any(|ext| source_lower.ends_with(&format!(".{}", ext)));

    if !is_allowed {
        return Err("Only image and markdown files are allowed".to_string());
    }

    // Verify source file exists
    let source = PathBuf::from(&source_path);
    if !source.exists() {
        return Err(format!("Source file not found: {}", source_path));
    }

    // Calculate absolute project path
    let abs_project_path = if project_path == "." || project_path.is_empty() {
        env::current_dir().map_err(|e| format!("Failed to get current directory: {}", e))?
    } else {
        let p = PathBuf::from(&project_path);
        if p.is_relative() {
            let cwd = env::current_dir()
                .map_err(|e| format!("Failed to get current directory: {}", e))?;
            cwd.join(&p)
        } else {
            p
        }
    };

    let abs_project_path = abs_project_path
        .canonicalize()
        .map_err(|e| format!("Failed to resolve project path: {}", e))?;

    // Reuse a full-ID folder while migration is deferred.
    let attachments_dir = abs_project_path.join(".beads").join("attachments");
    let dest_dir = resolve_attachment_dir(&attachments_dir, &issue_id)?;

    // Create directory if needed
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("Failed to create attachments directory: {}", e))?;

    // Sanitize the original filename and handle duplicates
    let raw_filename = source
        .file_name()
        .ok_or_else(|| "Invalid source filename".to_string())?
        .to_string_lossy()
        .to_string();
    let sanitized = sanitize_filename(&raw_filename);
    let dest_filename = resolve_duplicate_filename(&dest_dir, &sanitized);
    let dest_path = dest_dir.join(&dest_filename);

    // Copy the file
    fs::copy(&source, &dest_path).map_err(|e| format!("Failed to copy file: {}", e))?;

    log::info!("[copy_file_to_attachments] Copied to: {}", dest_path.display());

    // Return just the filename (frontend doesn't need to store it in external_ref)
    Ok(dest_filename)
}

// ============================================================================
// Filesystem-based Attachment Commands
// ============================================================================

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentFile {
    pub filename: String,
    pub file_type: String,   // "image" or "markdown"
    pub path: String,        // absolute path
    pub modified: u64,       // mtime in epoch seconds (for sorting)
}

/// List all attachments for an issue by reading the filesystem directly.
/// Returns images and markdown files sorted by modification time (newest first).
#[tauri::command]
async fn list_attachments(project_path: String, issue_id: String) -> Result<Vec<AttachmentFile>, String> {
    let abs_project_path = if project_path == "." || project_path.is_empty() {
        env::current_dir().map_err(|e| format!("Failed to get current directory: {}", e))?
    } else {
        let p = PathBuf::from(&project_path);
        if p.is_relative() {
            let cwd = env::current_dir()
                .map_err(|e| format!("Failed to get current directory: {}", e))?;
            cwd.join(&p)
        } else {
            p
        }
    };

    let attachments_dir = abs_project_path.join(".beads").join("attachments");
    let issue_dir = resolve_attachment_dir(&attachments_dir, &issue_id)?;

    if !issue_dir.exists() || !issue_dir.is_dir() {
        return Ok(vec![]);
    }

    let mut files: Vec<AttachmentFile> = Vec::new();

    let entries = fs::read_dir(&issue_dir)
        .map_err(|e| format!("Failed to read attachment directory: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() { continue; }

        let name = entry.file_name().to_string_lossy().to_string();
        // Skip legacy index.json files
        if name == "index.json" { continue; }

        let file_type = classify_attachment(&name);
        // Only return images and markdown
        if file_type == "other" { continue; }

        let modified = entry.metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        files.push(AttachmentFile {
            filename: name,
            file_type: file_type.to_string(),
            path: path.to_string_lossy().to_string(),
            modified,
        });
    }

    // Sort by mtime descending (newest first)
    files.sort_by(|a, b| b.modified.cmp(&a.modified));

    Ok(files)
}

/// Delete an attachment file by filename within an issue's attachment directory.
#[tauri::command]
async fn delete_attachment(project_path: String, issue_id: String, filename: String) -> Result<(), String> {
    log::info!("[delete_attachment] project: {}, issue: {}, file: {}", project_path, issue_id, filename);

    // Security: reject path traversal
    if filename.contains('/') || filename.contains('\\') || filename.contains("..") {
        return Err("Invalid filename".to_string());
    }

    let abs_project_path = if project_path == "." || project_path.is_empty() {
        env::current_dir().map_err(|e| format!("Failed to get current directory: {}", e))?
    } else {
        let p = PathBuf::from(&project_path);
        if p.is_relative() {
            let cwd = env::current_dir()
                .map_err(|e| format!("Failed to get current directory: {}", e))?;
            cwd.join(&p)
        } else {
            p
        }
    };

    let abs_project_path = abs_project_path
        .canonicalize()
        .map_err(|e| format!("Failed to resolve project path: {}", e))?;

    let attachments_dir = abs_project_path.join(".beads").join("attachments");
    let issue_dir = resolve_attachment_dir(&attachments_dir, &issue_id)?;
    let file_path = issue_dir.join(&filename);

    if !file_path.exists() {
        log::info!("[delete_attachment] File does not exist: {:?}", file_path);
        return Ok(());
    }

    // Security: verify file is inside .beads/attachments/
    let canonical = file_path.canonicalize()
        .map_err(|e| format!("Failed to resolve path: {}", e))?;
    let canonical_str = canonical.to_string_lossy();
    if !canonical_str.contains("/.beads/attachments/") {
        return Err("Can only delete files inside .beads/attachments/".to_string());
    }

    fs::remove_file(&file_path)
        .map_err(|e| format!("Failed to delete file: {}", e))?;

    log::info!("[delete_attachment] Deleted: {:?}", file_path);

    // Cleanup empty folder (issue_dir already resolved above via resolve_attachment_dir)
    if issue_dir.exists() {
        if let Ok(entries) = fs::read_dir(&issue_dir) {
            // Count non-index.json entries
            let count = entries.flatten()
                .filter(|e| e.file_name().to_string_lossy() != "index.json")
                .count();
            if count == 0 {
                // Remove index.json if present, then the directory
                let _ = fs::remove_file(issue_dir.join("index.json"));
                let _ = fs::remove_dir(&issue_dir);
                log::info!("[delete_attachment] Cleaned up empty folder: {:?}", issue_dir);
            }
        }
    }

    Ok(())
}

#[derive(Debug, Serialize)]
pub struct TextData {
    pub content: String,
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<TextData, String> {
    log_info!("[read_text_file] Reading: {}", path);

    // Security: Only allow markdown file extensions
    let path_lower = path.to_lowercase();
    let is_markdown = path_lower.ends_with(".md") || path_lower.ends_with(".markdown");

    if !is_markdown {
        return Err("Only markdown files are allowed".to_string());
    }

    // Verify file exists
    if !std::path::Path::new(&path).exists() {
        return Err(format!("File not found: {}", path));
    }

    // Security: Canonicalize to resolve symlinks/.. and verify inside .beads/attachments/
    let canonical = std::path::Path::new(&path).canonicalize()
        .map_err(|e| format!("Failed to resolve path: {}", e))?;
    let canonical_str = canonical.to_string_lossy();
    if !canonical_str.contains("/.beads/attachments/") {
        log_warn!("[read_text_file] Refusing to read file outside attachments: {} (resolved: {})", path, canonical_str);
        return Err("Can only read files inside .beads/attachments/".to_string());
    }

    // Read file as UTF-8
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read file: {}", e))?;

    Ok(TextData { content })
}

#[tauri::command]
async fn write_text_file(path: String, content: String) -> Result<(), String> {
    log_info!("[write_text_file] Writing: {}", path);

    // Security: Only allow markdown file extensions
    let path_lower = path.to_lowercase();
    let is_markdown = path_lower.ends_with(".md") || path_lower.ends_with(".markdown");

    if !is_markdown {
        return Err("Only markdown files are allowed".to_string());
    }

    // Verify file exists (no creation of new files)
    if !std::path::Path::new(&path).exists() {
        return Err(format!("File not found: {}", path));
    }

    // Security: Canonicalize to resolve symlinks/.. and verify inside .beads/attachments/
    let canonical = std::path::Path::new(&path).canonicalize()
        .map_err(|e| format!("Failed to resolve path: {}", e))?;
    let canonical_str = canonical.to_string_lossy();
    if !canonical_str.contains("/.beads/attachments/") {
        log_warn!("[write_text_file] Refusing to write file outside attachments: {} (resolved: {})", path, canonical_str);
        return Err("Can only write files inside .beads/attachments/".to_string());
    }

    // Write content to file
    fs::write(&path, &content)
        .map_err(|e| format!("Failed to write file: {}", e))?;

    log_info!("[write_text_file] Written {} bytes to {}", content.len(), path);
    Ok(())
}

// ============================================================================
// File Watcher Commands
// ============================================================================

#[tauri::command]
fn start_watching(
    path: String,
    app: tauri::AppHandle,
    state: tauri::State<'_, Mutex<WatcherState>>,
) -> Result<(), String> {
    let mut watcher_state = state.lock().map_err(|e| format!("Lock error: {}", e))?;
    watcher_state.watch_session_id = watcher_state.watch_session_id.wrapping_add(1);
    let watch_session_id = watcher_state.watch_session_id;

    // Stop existing watcher if any
    if watcher_state.debouncer.is_some() {
        log::info!("[watcher] Stopping previous watcher for: {:?}", watcher_state.watched_path);
        if let Some(previous_path) = watcher_state.watched_path.clone() {
            if let Some(previous_emit_state) = watcher_state.project_emit_state.get(&previous_path) {
                if let Ok(mut emit_state) = previous_emit_state.lock() {
                    emit_state.session_id = watch_session_id;
                    emit_state.pending = false;
                    emit_state.flush_scheduled = false;
                }
            }
            watcher_state.project_emit_state.remove(&previous_path);
        }
        watcher_state.debouncer = None;
        watcher_state.watched_path = None;
    }

    log_info!("[watcher] start path={} session={}", path, watch_session_id);

    let beads_dir = poll_beads_dir(&path)?;

    let project_path = path.clone();
    let app_handle = app.clone();
    let project_emit_state = watcher_state
        .project_emit_state
        .entry(path.clone())
        .or_insert_with(|| Arc::new(Mutex::new(ProjectWatcherEmitState::new(watch_session_id))))
        .clone();
    {
        let mut emit_state = project_emit_state
            .lock()
            .map_err(|e| format!("Watcher emit-state lock error: {}", e))?;
        *emit_state = ProjectWatcherEmitState::new(watch_session_id);
    }

    let mut debouncer = new_debouncer(
        Duration::from_millis(WATCHER_DEBOUNCE_INTERVAL_MS),
        move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify::Error>| {
            match res {
                Ok(events) => {
                    let relevant_count = events
                        .iter()
                        .filter(|event| should_process_watcher_event(event))
                        .count();
                    if relevant_count == 0 {
                        return;
                    }
                    // Ignore embedded bd's own read-only manifest rewrites.
                    if let Ok(Some(current @ PollRevision::Embedded(..))) = poll_revision(&project_path) {
                        if LAST_POLL_REVISION.lock().unwrap().get(&project_path) == Some(&current) {
                            return;
                        }
                    }

                    let mut emit_now = false;
                    let mut schedule_delayed_emit = false;
                    let counters;
                    let min_interval = watcher_min_emit_interval();

                    match project_emit_state.lock() {
                        Ok(mut emit_state) => {
                            if emit_state.session_id != watch_session_id {
                                return;
                            }

                            let can_emit_now = emit_state
                                .last_emit
                                .map(|last| last.elapsed() >= min_interval)
                                .unwrap_or(true);

                            if can_emit_now {
                                emit_state.pending = false;
                                emit_state.last_emit = Some(Instant::now());
                                emit_state.emitted_batches += 1;
                                counters = Some((emit_state.emitted_batches, emit_state.suppressed_batches));
                                emit_now = true;
                            } else {
                                emit_state.pending = true;
                                emit_state.suppressed_batches += 1;
                                counters = Some((emit_state.emitted_batches, emit_state.suppressed_batches));
                                if !emit_state.flush_scheduled {
                                    emit_state.flush_scheduled = true;
                                    schedule_delayed_emit = true;
                                }
                            }
                        }
                        Err(err) => {
                            log::error!("[watcher] Failed to lock emit state for {}: {}", project_path, err);
                            return;
                        }
                    }

                    if emit_now {
                        emit_beads_changed(&app_handle, &project_path);
                        if let Some((emitted, suppressed)) = counters {
                            log::info!(
                                "[watcher] Emitted coalesced update for {} (events={}, relevant={}, emitted={}, suppressed={})",
                                project_path,
                                events.len(),
                                relevant_count,
                                emitted,
                                suppressed
                            );
                        }
                    } else if let Some((emitted, suppressed)) = counters {
                        log::info!(
                            "[watcher] Suppressed watcher batch for {} (events={}, relevant={}, emitted={}, suppressed={})",
                            project_path,
                            events.len(),
                            relevant_count,
                            emitted,
                            suppressed
                        );
                    }

                    if schedule_delayed_emit {
                        schedule_pending_watcher_emit(
                            app_handle.clone(),
                            project_path.clone(),
                            project_emit_state.clone(),
                            watch_session_id,
                        );
                    }
                }
                Err(e) => {
                    log::error!("[watcher] Error: {:?}", e);
                }
            }
        },
    ).map_err(|e| format!("Failed to create watcher: {}", e))?;

    // Watch .beads/ directory
    // Dolt backend: recursive (changes happen in .dolt/ subdirectories)
    // SQLite backend: non-recursive (all target files are at root level)
    let watch_mode = if project_uses_dolt(&beads_dir) {
        notify::RecursiveMode::Recursive
    } else {
        notify::RecursiveMode::NonRecursive
    };
    debouncer.watcher().watch(
        beads_dir.as_path(),
        watch_mode,
    ).map_err(|e| format!("Failed to watch .beads/: {}", e))?;

    log::info!("[watcher] Started watching: {}", beads_dir.display());
    watcher_state.debouncer = Some(debouncer);
    watcher_state.watched_path = Some(path);

    Ok(())
}

#[tauri::command]
fn stop_watching(
    state: tauri::State<'_, Mutex<WatcherState>>,
) -> Result<(), String> {
    let mut watcher_state = state.lock().map_err(|e| format!("Lock error: {}", e))?;
    watcher_state.watch_session_id = watcher_state.watch_session_id.wrapping_add(1);
    let watch_session_id = watcher_state.watch_session_id;

    if watcher_state.debouncer.is_some() {
        log::info!("[watcher] Stopped watching: {:?}", watcher_state.watched_path);
        if let Some(previous_path) = watcher_state.watched_path.clone() {
            if let Some(previous_emit_state) = watcher_state.project_emit_state.get(&previous_path) {
                if let Ok(mut emit_state) = previous_emit_state.lock() {
                    emit_state.session_id = watch_session_id;
                    emit_state.pending = false;
                    emit_state.flush_scheduled = false;
                }
            }
            watcher_state.project_emit_state.remove(&previous_path);
        }
        watcher_state.debouncer = None;
        watcher_state.watched_path = None;
    }

    Ok(())
}

#[derive(Debug, Serialize)]
struct WatcherStatusInfo {
    active: bool,
    #[serde(rename = "watchedPath")]
    watched_path: Option<String>,
}

#[tauri::command]
fn get_watcher_status(
    state: tauri::State<'_, Mutex<WatcherState>>,
) -> Result<WatcherStatusInfo, String> {
    let watcher_state = state.lock().map_err(|e| format!("Lock error: {}", e))?;

    Ok(WatcherStatusInfo {
        active: watcher_state.debouncer.is_some(),
        watched_path: watcher_state.watched_path.clone(),
    })
}

// ============================================================================
// External Data Source Commands
// ============================================================================

#[tauri::command]
async fn fetch_external_data(url: String) -> Result<String, String> {
    log_info!("[probe] GET {}", url);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let response = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;

    if !response.status().is_success() {
        let err = format!("HTTP {}: {}", response.status().as_u16(), response.status().canonical_reason().unwrap_or("Unknown"));
        log_error!("[probe] GET failed: {}", err);
        return Err(err);
    }

    response.text().await.map_err(|e| format!("Failed to read response: {}", e))
}

#[tauri::command]
async fn check_external_health(url: String) -> Result<bool, String> {
    let health_url = format!("{}/health", url.trim_end_matches('/'));
    log_info!("[probe] Health check: {}", health_url);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    match client.get(&health_url).send().await {
        Ok(response) => Ok(response.status().is_success()),
        Err(_) => Ok(false),
    }
}

#[tauri::command]
async fn post_external_data(url: String, body: String) -> Result<String, String> {
    log_info!("[probe] POST {}", url);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let response = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    response.text().await.map_err(|e| format!("Failed to read response: {}", e))
}

#[tauri::command]
async fn delete_external_data(url: String) -> Result<String, String> {
    log_info!("[probe] DELETE {}", url);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let response = client
        .delete(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    response.text().await.map_err(|e| format!("Failed to read response: {}", e))
}

#[tauri::command]
async fn patch_external_data(url: String, body: String) -> Result<String, String> {
    log_info!("[probe] PATCH {}", url);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let response = client
        .patch(&url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    response.text().await.map_err(|e| format!("Failed to read response: {}", e))
}

// ============================================================================
// Project Profile Helpers
// ============================================================================

/// Exposes the internal `project_uses_dolt` check to the frontend.
/// Returns true when the project at `cwd` uses a Dolt backend.
/// Errors are surfaced as Err(String) so the TS caller can .catch(() => false).
#[tauri::command]
fn get_project_uses_dolt(cwd: String) -> Result<bool, String> {
    let beads_dir = std::path::Path::new(&cwd).join(".beads");
    Ok(project_uses_dolt(&beads_dir))
}

// ============================================================================
// Probe Launcher
// ============================================================================

#[tauri::command]
async fn launch_probe(port: u16) -> Result<String, String> {
    use std::process::Stdio;

    let health_url = format!("http://127.0.0.1:{}/health", port);

    // Check if probe is already reachable via HTTP health endpoint
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    if let Ok(resp) = client.get(&health_url).send().await {
        if resp.status().is_success() {
            log_info!("[probe] Already running on port {}", port);
            return Ok("already running".to_string());
        }
    }

    // Determine binary: BEADS_PROBE_BIN env var, fallback to "beads-probe"
    let bin = env::var("BEADS_PROBE_BIN").unwrap_or_else(|_| "beads-probe".to_string());
    log_info!("[probe] Launching: {} --port {}", bin, port);

    let child = Command::new(&bin)
        .arg("--port")
        .arg(port.to_string())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to spawn {}: {}", bin, e))?;

    // Store child handle so it lives as long as the app
    if let Ok(mut guard) = PROBE_CHILD.lock() {
        *guard = Some(child);
    }

    log_info!("[probe] Launched on port {}", port);
    Ok("launched".to_string())
}

// ============================================================================
// App Entry Point
// ============================================================================

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Load .env file (dev only — in prod there's no .env, env vars come from the system)
    let _ = dotenvy::dotenv();

    tauri::Builder::default()
        .manage(Mutex::new(WatcherState::default()))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // MCP server for AI-driven UI testing. Gated by the `dev-mcp` Cargo
            // feature — opens an IPC channel so Claude Code can drive the webview.
            // See src-tauri/PI_RULES.md → "AI-Driven UI Testing".
            //
            // We pin the socket path to literal `/tmp/tauri-mcp.sock` because the
            // npm bridge (`tauri-plugin-mcp-server`) hard-codes that path, while
            // the Rust default (`std::env::temp_dir()`) resolves to `$TMPDIR`
            // (`/var/folders/.../T/`) on macOS — a mismatch would cause silent
            // connect failures.
            #[cfg(feature = "dev-mcp")]
            app.handle().plugin(tauri_plugin_mcp::init_with_config(
                tauri_plugin_mcp::PluginConfig::new("beads-issue-tracker".to_string())
                    .socket_path(std::path::PathBuf::from("/tmp/tauri-mcp.sock")),
            ))?;

            // Enable logging in both debug and release builds
            let log_level = if cfg!(debug_assertions) {
                log::LevelFilter::Debug
            } else {
                log::LevelFilter::Info
            };
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(log_level)
                    .max_file_size(5_000_000) // 5 MB max per log file
                    .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne) // Keep only one backup
                    .target(tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::LogDir { file_name: Some("beads.log".into()) },
                    ))
                    .target(tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::Stdout,
                    ))
                    .build(),
            )?;

            // Create the main window from config, applying titleBarStyle only on macOS
            let window_config = &app.config().app.windows[0];
            #[allow(unused_mut)]
            let mut builder = WebviewWindowBuilder::from_config(app.handle(), window_config)?;
            #[cfg(target_os = "macos")]
            {
                builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay);
            }
            builder.build()?;

            // Log startup info
            log::info!("=== Beads Task-Issue Tracker starting ===");
            log::info!("[startup] Extended PATH: {}", get_extended_path());

            Ok(())
        })
        .invoke_handler(guard_project_ipc(tauri::generate_handler![
            initialize_cli,
            bd_sync,
            bd_repair_database,
            bd_migrate_to_dolt,
            bd_check_needs_migration,
            bd_cleanup_stale_locks,
            bd_check_changed,
            bd_reset_mtime,
            bd_poll_data,
            bd_poll_data_cached,
            bd_issue_date,
            bd_merge_slot,
            gates::bd_gate_create,
            gates::bd_gate_check,
            gates::bd_gate_resolve,
            bd_list,
            bd_count,
            bd_ready,
            bd_status,
            bd_statuses,
            bd_types,
            bd_show,
            bd_create,
            get_logging_enabled,
            set_logging_enabled,
            get_verbose_logging,
            set_verbose_logging,
            clear_logs,
            export_logs,
            read_logs,
            get_log_path_string,
            log_frontend,
            get_bd_version,
            check_bd_compatibility,
            bd_update,
            bd_close,
            bd_delete,
            bd_comments_add,
            bd_history,
            bd_dep_add,
            bd_dep_remove,
            bd_dep_add_relation,
            bd_dep_remove_relation,
            bd_available_relation_types,
            fs_exists,
            fs_list,
            check_for_updates,
            check_for_updates_demo,
            check_bd_cli_update,
            download_and_install_update,
            open_image_file,
            read_image_file,
            copy_file_to_attachments,
            list_attachments,
            delete_attachment,
            read_text_file,
            write_text_file,
            check_refs_migration,
            migrate_attachment_refs,
            start_watching,
            stop_watching,
            get_watcher_status,
            fetch_external_data,
            check_external_health,
            post_external_data,
            delete_external_data,
            patch_external_data,
            launch_probe,
            get_project_uses_dolt,
        ]))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_bd(binary: &str) -> Result<ActiveBd, String> {
        assert_eq!(binary, "bd");
        Ok(ActiveBd { binary: binary.into(), version: "bd version 1.4.0".into(), tuple: (1, 4, 0) })
    }

    #[test]
    fn initialize_profile_defaults_only_absent_choices_to_bd() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("settings.json");
        for config in [None, Some("{}"), Some(r#"{"cli_binary":"bd"}"#)] {
            if let Some(config) = config { fs::write(&path, config).unwrap(); }
            let mut active = None;
            assert_eq!(initialize_profile(&mut active, &path, false, fake_bd), Ok(CliStatus::Ready));
            assert_eq!(active.unwrap().tuple, (1, 4, 0));
            assert_eq!(fs::read_to_string(&path).ok().as_deref(), config);
        }
        fs::write(&path, "{").unwrap();
        assert!(initialize_profile(&mut None, &path, false, |_| panic!("invalid config")).is_err());
    }

    #[test]
    fn initialize_profile_requires_explicit_choice_before_probing_or_saving() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("settings.json");
        for binary in ["br", "/bin/br-0.1.13", " /usr/local/bin/br ", r"C:\Tools\BR.EXE",
            "/bin/beads_rust@0.1.13", r"C:\Tools\BEADS-RUST_0.1.13.EXE", "/bin/beads-rust.1"] {
            save_config(&path, &AppConfig { cli_binary: binary.into() }).unwrap();
            let mut active = None;
            let status = initialize_profile(&mut active, &path, false, |_| panic!("early probe"));
            assert_eq!(status, Ok(CliStatus::ConfirmationRequired));
            assert!(active.is_none());
            let failure = initialize_profile(&mut active, &path, true, |bin| {
                assert_eq!(bin, "bd");
                Err("BD_UNAVAILABLE".into())
            });
            assert_eq!(failure, Err("BD_UNAVAILABLE".into()));
            assert!(active.is_none());
            assert_eq!(load_config(&path).unwrap().cli_binary, binary);
            assert_eq!(initialize_profile(&mut active, &path, true, fake_bd), Ok(CliStatus::Ready));
            assert_eq!(load_config(&path).unwrap().cli_binary, "bd");
            assert_eq!(active.unwrap().binary, "bd");
        }
    }

    #[test]
    fn initialize_profile_does_not_activate_on_persist_failure() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("settings.json");
        fs::write(&path, r#"{"cli_binary":"br"}"#).unwrap();
        let mut active = None;
        let result = initialize_profile(&mut active, &path, true, |bin| {
            fs::rename(&path, tmp.path().join("original")).unwrap();
            fs::create_dir(&path).unwrap(); // persist must fail even as root
            fake_bd(bin)
        });
        assert!(result.unwrap_err().starts_with("BD_SAVE_FAILED:"));
        assert!(active.is_none());
    }

    #[test]
    fn ipc_allowed_blocks_project_commands_before_initialization() {
        assert!(ipc_allowed("initialize_cli"));
        for command in ["bd_poll_data", "bd_poll_data_cached", "bd_statuses", "bd_types", "bd_sync",
            "bd_update", "bd_repair_database", "bd_migrate_to_dolt", "bd_check_needs_migration",
            "get_project_uses_dolt", "list_attachments", "delete_attachment", "check_refs_migration",
            "start_watching", "fs_exists", "fs_list", "launch_probe", "check_bd_cli_update", "unknown"] {
            assert!(!ipc_allowed(command), "{command}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn validate_bd_probes_outside_the_project_and_rejects_other_executables() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let tmp = tempfile::tempdir().unwrap();
        let cli = tmp.path().join("bd");
        let legacy = tmp.path().join("br");
        fs::write(&legacy, "#!/bin/sh\ntouch \"$0.called\"\n").unwrap();
        fs::set_permissions(&legacy, fs::Permissions::from_mode(0o700)).unwrap();
        symlink(&legacy, &cli).unwrap();
        let settings = tmp.path().join("settings.json");
        save_config(&settings, &AppConfig { cli_binary: cli.display().to_string() }).unwrap();
        assert_eq!(initialize_profile(&mut None, &settings, false, |_| panic!("legacy alias")),
            Ok(CliStatus::ConfirmationRequired));
        assert!(validate_bd(legacy.to_str().unwrap()).is_err());
        assert!(validate_bd(cli.to_str().unwrap()).is_err());
        assert!(!legacy.with_extension("called").exists());
        assert!(!cli.with_extension("called").exists());
        fs::remove_file(&cli).unwrap();
        assert!(validate_bd(cli.to_str().unwrap()).is_err());
        for version in ["other 1.4.0", "bd unknown", "bd version 1.4.0"] {
            fs::write(&cli, format!("#!/bin/sh\n[ \"$*\" = --version ] || exit 1\npwd > \"$0.cwd\"\necho '{version}'\n")).unwrap();
            fs::set_permissions(&cli, fs::Permissions::from_mode(0o700)).unwrap();
            let result = validate_bd(cli.to_str().unwrap());
            assert_eq!(result.is_ok(), version == "bd version 1.4.0");
            let cwd = fs::read_to_string(cli.with_extension("cwd")).unwrap();
            assert!(!std::path::Path::new(cwd.trim()).exists(), "probe should use a disposable directory");
        }
    }

    #[test]
    fn check_refs_migration_leaves_legacy_data_untouched() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join(".beads");
        let folder = dir.join("attachments/test-1");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("note.md"), "keep").unwrap();
        let json = r#"{"id":"test-1","external_ref":"att:note.md"}"#;
        fs::write(dir.join("issues.jsonl"), json).unwrap();
        let status = tauri::async_runtime::block_on(check_refs_migration(Some(tmp.path().display().to_string()))).unwrap();
        assert!(status.needs_migration);
        assert_eq!((status.ref_count, status.folder_count), (1, 1));
        assert_eq!(resolve_attachment_dir(&dir.join("attachments"), "test-1").unwrap(), folder);
        assert_eq!(fs::read_to_string(folder.join("note.md")).unwrap(), "keep");
        assert_eq!(fs::read_to_string(dir.join("issues.jsonl")).unwrap(), json);
        assert!(!dir.join(".migrated-attachments").exists());
    }



    #[cfg(unix)]
    #[test]
    fn find_bd_skips_non_executable_files_and_accepts_explicit_versioned_paths() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let bin = tmp.path().join("bin");
        fs::create_dir(&bin).unwrap();
        fs::write(tmp.path().join("bd"), "not executable").unwrap();
        let bd = bin.join("bd");
        fs::write(&bd, "#!/bin/sh\necho 'bd version 1.4.0'").unwrap();
        fs::set_permissions(&bd, fs::Permissions::from_mode(0o700)).unwrap();
        let search = env::join_paths([tmp.path(), &bin]).unwrap();
        assert_eq!(find_bd(search.to_str().unwrap()), Some(bd.clone()));
        let versioned = bin.join("bd-1.4.0");
        fs::rename(bd, &versioned).unwrap();
        assert_eq!(validate_bd(versioned.to_str().unwrap()).unwrap().tuple, (1, 4, 0));
    }

    #[test]
    fn deferred_attachments_stay_together_and_folder_only_migration_works_without_jsonl() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join(".beads");
        let root = dir.join("attachments");
        fs::create_dir_all(root.join("demo-abc")).unwrap();
        let note = tmp.path().join("note.md");
        fs::write(&note, "keep").unwrap();
        let path = tmp.path().display().to_string();
        tauri::async_runtime::block_on(async {
            copy_file_to_attachments(path.clone(), note.display().to_string(), "demo-abc".into()).await.unwrap();
            assert!(root.join("demo-abc/note.md").is_file());
            assert!(!root.join("abc").exists());
            assert_eq!(list_attachments(path.clone(), "demo-abc".into()).await.unwrap().len(), 1);
            let status = check_refs_migration(Some(path.clone())).await.unwrap();
            assert_eq!((status.ref_count, status.folder_count), (0, 1));
            assert!(migrate_attachment_refs(Some(path)).await.unwrap().success);
        });
        assert_eq!(fs::read_to_string(root.join("abc/note.md")).unwrap(), "keep");
        assert!(dir.join(".migrated-attachments").is_file());
    }

    #[test]
    fn migration_conflict_and_backup_failure_preserve_originals_without_marking_success() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join(".beads");
        let root = dir.join("attachments");
        fs::create_dir_all(root.join("demo-abc")).unwrap();
        fs::create_dir(root.join("abc")).unwrap();
        let json = r#"{"id":"demo-abc","external_ref":"att:note.md|redmine-1"}"#;
        let backup = dir.join("issues.jsonl.bak-refs-v3-migration");
        fs::write(dir.join("issues.jsonl"), json).unwrap();
        let run = || tauri::async_runtime::block_on(migrate_attachment_refs(Some(tmp.path().display().to_string())));
        assert!(run().is_err());
        assert!(!backup.exists());
        fs::remove_dir(root.join("abc")).unwrap();
        fs::create_dir(&backup).unwrap();
        assert!(run().is_err());
        assert!(!dir.join(".migrated-attachments").exists());
        assert!(root.join("demo-abc").is_dir());
        assert_eq!(fs::read_to_string(dir.join("issues.jsonl")).unwrap(), json);
        fs::remove_dir(&backup).unwrap();
        assert_eq!(run().unwrap().refs_updated, 1);
        assert_eq!(fs::read_to_string(backup).unwrap(), json);
        assert!(dir.join(".migrated-attachments").is_file());
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "run separately with isolated HOME and absolute BD_TEST_BINARY (bd 1.3.4 or 1.4.0)"]
    fn redirect_opens_without_migration() {
        use std::os::unix::fs::PermissionsExt;

        for key in ["BEADS_DB", "BEADS_DIR", "BEADS_PATH"] {
            assert!(env::var_os(key).is_none(), "unset {key} before running this test");
        }
        let binary = env::var("BD_TEST_BINARY").unwrap();
        let target = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        for args in [
            &["init", "-p", "redir", "--skip-hooks", "--skip-agents"][..],
            &["create", "redirected issue", "--silent"],
        ] {
            let out = Command::new(&binary).current_dir(target.path()).args(args).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        }
        let dir = project.path().join(".beads");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("redirect"), format!("{}/.beads\n", target.path().display())).unwrap();
        // Record forbidden calls even when the automatic sync ignores a CLI failure.
        let cli = project.path().join("bd");
        fs::write(&cli, r#"#!/bin/sh
case "$1" in
    sync|migrate|init|doctor) echo "$*" >> "$0.calls"; exit 1 ;;
esac
exec "$BD_TEST_BINARY" "$@"
"#).unwrap();
        fs::set_permissions(&cli, fs::Permissions::from_mode(0o700)).unwrap();
        *ACTIVE_BD.lock().unwrap() = Some(validate_bd(cli.to_str().unwrap()).unwrap());
        // Even a modern project without local Dolt markers must not run remote sync.
        let unmarked = tempfile::tempdir().unwrap();
        fs::create_dir(unmarked.path().join(".beads")).unwrap();
        sync_bd_database(unmarked.path().to_str());
        let cwd = Some(project.path().display().to_string());
        tauri::async_runtime::block_on(async {
            let direct = Some(target.path().display().to_string());
            assert_eq!(bd_sync(direct.clone()).await.unwrap(), SyncOutcome::Skipped);
            bd_poll_data(direct, None).await.unwrap();
            assert!(!bd_check_needs_migration(cwd.clone()).await.unwrap().needs_migration);
            let data = bd_poll_data(cwd.clone(), None).await.unwrap();
            assert!(data.open_issues.iter().any(|issue| issue.title == "redirected issue"));
            assert!(data.includes_infra);
            assert!(bd_poll_data(cwd.clone(), None).await.unwrap().includes_infra);
            assert_eq!(bd_sync(cwd.clone()).await.unwrap_err(), "SYNC_REDIRECT_UNAVAILABLE");
            assert!(!check_refs_migration(cwd.clone()).await.unwrap().needs_migration);
            assert!(!dir.join(".migrated-attachments").exists());
            let stale = r#"{"id":"old-1","external_ref":"att:old"}"#;
            fs::write(dir.join("issues.jsonl"), stale).unwrap();
            let target_dir = target.path().join(".beads");
            fs::write(target_dir.join("issues.jsonl"), stale).unwrap();
            let data = bd_poll_data(cwd.clone(), None).await.unwrap();
            assert!(POLL_MEMO.lock().unwrap().contains_key(cwd.as_ref().unwrap()));
            bd_reset_mtime(cwd.clone()).await.unwrap();
            bd_poll_data(cwd.clone(), None).await.unwrap();
            assert!(!bd_check_changed(cwd.clone()).await.unwrap());
            let out = Command::new(&binary).current_dir(target.path())
                .args(["update", &data.open_issues[0].id, "--title", "externally updated"])
                .output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            assert!(bd_check_changed(cwd.clone()).await.unwrap());
            let refreshed = bd_poll_data(cwd.clone(), None).await.unwrap();
            assert_eq!(refreshed.open_issues[0].title, "externally updated");
            assert_eq!(fs::read_to_string(target_dir.join("issues.jsonl")).unwrap(), stale);
            fs::write(dir.join("redirect"), "missing/.beads").unwrap();
            assert!(bd_check_changed(cwd.clone()).await.is_err());
            assert_eq!(bd_poll_data(cwd.clone(), None).await.err().as_deref(), Some("POLL_PATH_UNAVAILABLE"));
            assert!(bd_poll_data_cached(cwd.clone().unwrap()).await.unwrap().is_none());
            assert!(!check_refs_migration(cwd.clone()).await.unwrap().needs_migration);
            assert!(migrate_attachment_refs(cwd.clone()).await.is_err());
            assert_eq!(fs::read_to_string(dir.join("issues.jsonl")).unwrap(), stale);
            assert!(bd_migrate_to_dolt(cwd).await.unwrap_err().contains("Cannot confirm legacy"));
        });
        assert!(!cli.with_extension("calls").exists());
    }

    #[test]
    #[ignore = "run separately with isolated HOME and absolute BD_TEST_BINARY (bd 1.3.4 or 1.4.0)"]
    fn delete_preserves_other_attachments() {
        let binary = env::var("BD_TEST_BINARY").unwrap();
        *ACTIVE_BD.lock().unwrap() = Some(validate_bd(&binary).unwrap());
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let bd = |args: &[&str]| {
            let out = Command::new(&binary).current_dir(root).args(args).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        bd(&["init", "-p", "att", "--skip-hooks", "--skip-agents"]);
        let target = bd(&["create", "target", "--silent"]);
        let normal = bd(&["create", "normal", "--silent"]);
        let gate = bd(&["create", "hidden", "-t", "gate", "--silent"]);
        let skipped = bd(&["create", "skipped", "--silent"]);
        let list = bd(&["list", "--all", "--limit=0", "--json"]);
        assert!(!list.contains(&gate));
        assert!(bd(&["list", "--all", "--limit=0", "--include-gates", "--json"]).contains(&gate));
        let mut rows: Vec<serde_json::Value> = serde_json::from_str(&list).unwrap();
        rows.iter_mut().find(|r| r["id"] == skipped).unwrap()["title"] = serde_json::json!([]);
        let parsed = parse_issues_tolerant(&serde_json::to_string(&rows).unwrap(), "test").unwrap();
        assert!(parsed.iter().any(|r| r.id == normal));
        assert!(!parsed.iter().any(|r| r.id == skipped));

        let folder = |id: &str| root.join(".beads/attachments").join(issue_short_id(id));
        let delete = |id: &str| tauri::async_runtime::block_on(bd_delete(
            id.to_owned(), CwdOptions { cwd: Some(root.display().to_string()) },
        ));
        let missing = "att-zzzzzzzz";
        let owners = [target.as_str(), &normal, &gate, &skipped, missing];
        for id in owners {
            fs::create_dir_all(folder(id)).unwrap();
            fs::write(folder(id).join("note.md"), id).unwrap();
        }
        let check = |id: &str| assert_eq!(fs::read(folder(id).join("note.md")).unwrap(), id.as_bytes());
        assert!(delete(missing).is_err());
        owners.into_iter().for_each(check);
        delete(&target).unwrap();
        assert!(!folder(&target).exists());
        owners.into_iter().skip(1).for_each(check);
    }

    #[test]
    fn show_details_distinguishes_omitted_collections_from_empty() {
        for client in [
            None,
            Some((0, 60, 0)), Some((1, 2, 0)),
        ] {
            assert!(show_detail_flags(client).is_empty());
        }
        let mut raw = make_raw_issue("lab-1", "open", "task", 2, None);
        let unknown = transform_issue(raw.clone());
        assert!(unknown.comments_incomplete && unknown.dependents_incomplete);
        raw.comment_count = Some(0);
        raw.dependent_count = Some(0);
        let empty = transform_issue(raw.clone());
        assert!(!empty.comments_incomplete && !empty.dependents_incomplete);
        raw.comment_count = Some(1);
        raw.dependent_count = Some(1);
        let partial = transform_issue(raw.clone());
        assert!(partial.comments_incomplete && partial.dependents_incomplete);
        raw.comment_count = None;
        raw.comments_omitted = Some(true);
        assert!(transform_issue(raw).comments_incomplete);
    }

    #[test]
    fn history_reads_only_the_requested_issue_and_preserves_gaps() {
        use HistorySource::*;
        for id in ["", "--help", "add", "a-b c"] {
            assert!(Comments.command(id).is_err());
        }
        assert_eq!(Events.command("a-b").unwrap(), ("history", vec!["a-b".into(), "--events".into()]));
        assert_eq!(Versions.command("a-b").unwrap(), ("history", vec!["a-b".into()]));
        assert_eq!(Comments.command("a-b").unwrap(), ("comments", vec!["a-b".into()]));
        assert!(history_rows(Events, "a-b", "[]").unwrap().is_empty());
        for bad in ["", "null", r#"{"error":"failed"}"#] {
            assert!(history_rows(Events, "a-b", bad).is_err());
        }
        let rows = history_rows(Versions, "a-b", r#"[{"Issue":{"id":"a-b","title":"big","assignee":"B"}},null,{"Issue":{"id":"a-c"}}]"#).unwrap();
        assert_eq!(rows[0]["Issue"], serde_json::json!({"id":"a-b","assignee":"B"}));
        assert!(rows[1].is_null() && rows[2].is_null());
        assert!(history_rows(Comments, "a-b", r#"[{"issue_id":"a-c"}]"#).unwrap()[0].is_null());
    }

    #[test]
    #[ignore = "run separately with isolated HOME and absolute BD_TEST_BINARY (bd 1.3.4 or 1.4.0)"]
    fn bd_show_loads_comments_and_both_sides_of_blocks() {
        for key in ["BEADS_DB", "BEADS_DIR", "BEADS_PATH"] {
            assert!(env::var_os(key).is_none(), "unset {key} before running this test");
        }
        let binary = env::var("BD_TEST_BINARY").unwrap();
        *ACTIVE_BD.lock().unwrap() = Some(validate_bd(&binary).unwrap());
        let tmp = tempfile::tempdir().unwrap();
        let bd = |args: &[&str]| {
            let out = Command::new(&binary).current_dir(tmp.path()).args(args).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        bd(&["init", "-p", "lab", "--skip-hooks", "--skip-agents"]);
        let parent = bd(&["create", "Parent", "-t", "epic", "--silent"]);
        let id = bd(&["create", "Main", "--parent", &parent, "--silent"]);
        let child = bd(&["create", "Child", "--parent", &id, "--silent"]);
        let up = bd(&["create", "Up", "--silent"]);
        let down = bd(&["create", "Down", "--silent"]);
        bd(&["dep", "add", &id, &up]);
        bd(&["dep", "add", &down, &id]);
        let cwd = || CwdOptions { cwd: Some(tmp.path().display().to_string()) };
        tauri::async_runtime::block_on(async {
            bd_comments_add(id.clone(), "Probe".into(), cwd()).await.unwrap();
            let partial = parse_shown_issue(&bd(&["show", &id, "--json"])).unwrap().unwrap();
            assert!(partial.comments_incomplete && partial.dependents_incomplete);
            for _ in 0..2 {
                let issue = bd_show(id.clone(), cwd()).await.unwrap().unwrap();
                assert!(!issue.comments_incomplete && !issue.dependents_incomplete);
                assert_eq!(issue.comment_count, Some(1));
                assert_eq!(issue.comments.len(), 1);
                assert_eq!(issue.comments[0].content, "Probe");
                assert_eq!(issue.blocked_by.unwrap(), [up.clone()]);
                assert_eq!(issue.blocks.unwrap(), [down.clone()]);
                assert_eq!(issue.parent.unwrap().id, parent);
                let children = issue.children.unwrap();
                assert_eq!(children.len(), 1);
                assert_eq!(children[0].id, child);
                bd_poll_data(cwd().cwd, None).await.unwrap();
            }
        });
    }

    #[test]
    #[ignore = "run separately with isolated HOME and absolute BD_TEST_BINARY (bd 1.3.4 or 1.4.0)"]
    fn bd_ready_and_poll_match_cli_ids() {
        let binary = env::var("BD_TEST_BINARY").unwrap();
        *ACTIVE_BD.lock().unwrap() = Some(validate_bd(&binary).unwrap());
        let tmp = tempfile::tempdir().unwrap();
        let bd = |args: &[&str]| {
            let out = Command::new(&binary).current_dir(tmp.path()).args(args).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        bd(&["init", "-p", "lab", "--skip-hooks", "--skip-agents"]);
        bd(&["config", "set", "status.custom", "review:wip,acceptance:wip"]);
        for status in ["review", "acceptance"] {
            let id = bd(&["create", status, "--silent"]);
            bd(&["update", &id, "--status", status]);
        }
        let waiting = bd(&["create", "waiting", "--silent"]);
        let gate: serde_json::Value = serde_json::from_str(
            &bd(&["gate", "create", "--type", "human", "--blocks", &waiting, "--json"]),
        ).unwrap();
        let check = |count, unblocked, changed| {
            let json = bd(&["ready", "--limit=0", "--json"]);
            let rows: Vec<serde_json::Value> = serde_json::from_str(&json).unwrap();
            let mut expected: Vec<_> = rows.iter().map(|r| r["id"].as_str().unwrap()).collect();
            expected.sort();
            assert_eq!(expected.len(), count);
            assert_eq!(expected.contains(&waiting.as_str()), unblocked);
            let cwd = Some(tmp.path().display().to_string());
            tauri::async_runtime::block_on(async {
                let direct = bd_ready(CwdOptions { cwd: cwd.clone() }).await.unwrap();
                // The retry after a refused Ready reuses the already observed list revision.
                assert_eq!(bd_check_changed(cwd.clone()).await.unwrap(), changed);
                let poll = bd_poll_data(cwd, None).await.unwrap();
                for issues in [direct, poll.ready_issues.unwrap()] {
                    let mut ids: Vec<_> = issues.into_iter().map(|i| i.id).collect();
                    ids.sort();
                    assert_eq!(ids, expected);
                }
            });
        };
        let create = |count| {
            let titles: String = (0..count).map(|i| format!("## Free {count}-{i}\n\n")).collect();
            fs::write(tmp.path().join("batch.md"), titles).unwrap();
            bd(&["create", "--file", "batch.md"]);
        };
        create(5);
        check(5, false, true);
        assert!(!tmp.path().join(".beads/issues.jsonl").exists());
        assert!(POLL_MEMO.lock().unwrap().contains_key(&tmp.path().display().to_string()));
        bd(&["gate", "resolve", gate["id"].as_str().unwrap()]);
        check(6, true, true);
        create(95);
        check(101, true, true);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let cli = tmp.path().join("bd");
            fs::write(&cli, r#"#!/bin/sh
if [ "$1" = ready ]; then echo 'ready refused' >&2; exit 1; fi
exec "$BD_TEST_BINARY" "$@"
"#).unwrap();
            fs::set_permissions(&cli, fs::Permissions::from_mode(0o700)).unwrap();
            *ACTIVE_BD.lock().unwrap() = Some(validate_bd(cli.to_str().unwrap()).unwrap());
            let path = tmp.path().display().to_string();
            bd(&["create", "after failure", "--silent"]);
            let poll = tauri::async_runtime::block_on(bd_poll_data(Some(path.clone()), None)).unwrap();
            assert!(!poll.open_issues.is_empty());
            assert!(poll.ready_issues.is_none());
            assert!(poll.ready_error.unwrap().contains("ready refused"));
            assert!(!tauri::async_runtime::block_on(bd_check_changed(Some(path))).unwrap());
            *ACTIVE_BD.lock().unwrap() = Some(validate_bd(&binary).unwrap());
            check(102, true, false);
        }
    }

    #[test]
    fn notes_clear_is_versioned_and_replacement_never_forced() {
        let old = Some((1, 3, 4));
        let new = Some((1, 4, 0));
        assert_eq!(notes_update_args("", old).unwrap(), ["--notes", ""]);
        assert_eq!(notes_update_args("", new).unwrap(), ["--clear-notes"]);
        assert!(notes_update_args("", None).is_err());
        for client in [old, new] {
            assert_eq!(notes_update_args("two", client).unwrap(), ["--notes", "two"]);
        }
    }

    // -------------------------------------------------------------------------
    // should_use_export (pure helper, testable without global ACTIVE_BD)
    // -------------------------------------------------------------------------

    #[test]
    fn test_should_use_export_bd_major0_false() {
        assert!(!should_use_export(Some((0, 57, 0))));
    }

    #[test]
    fn test_should_use_export_bd_major1_true() {
        assert!(should_use_export(Some((1, 0, 0))));
    }

    #[test]
    fn system_records_use_list_only_on_supported_bd() {
        for version in [(1, 3, 4), (1, 4, 0), (2, 0, 0)] {
            let client = Some((version.0, version.1, version.2));
            assert!(!should_use_export(client));
            assert_eq!(system_list_flags(client), &["--include-gates", "--include-infra"]);
        }
        for client in [Some((1, 3, 3)), Some((1, 2, 0))] {
            assert!(should_use_export(client));
            assert!(system_list_flags(client).is_empty());
        }
        assert!(system_list_flags(None).is_empty());
    }

    #[test]
    fn comment_enrichment_preserves_list_membership() {
        let mut rows = vec![
            make_raw_issue("message", "open", "message", 2, None),
            make_raw_issue("task", "open", "task", 2, None),
        ];
        let mut task = make_raw_issue("task", "open", "task", 2, None);
        task.comments = Some(serde_json::from_str(
            r#"[{"id":"c","author":"Lab","text":"needle","created_at":"2026-01-01"}]"#
        ).unwrap());
        merge_list_comments(&mut rows, vec![task]);
        assert_eq!(rows[0].issue_type, "message");
        assert_eq!(rows[1].comments.as_ref().unwrap()[0].text.as_deref(), Some("needle"));
    }

    #[test]
    fn test_should_use_export_unknown_false() {
        assert!(!should_use_export(None));
    }

    // -------------------------------------------------------------------------
    // parse_issues_jsonl_tolerant
    // -------------------------------------------------------------------------

    #[test]
    fn issue_metadata_survives_list_and_export() {
        let mut issue: serde_json::Value = serde_json::from_str(&make_issue_line("kit-guq")).unwrap();
        issue["status"] = serde_json::json!("review");
        let metadata = serde_json::json!({"branch": "feat/guq", "worktree": "guq"});
        issue["metadata"] = metadata.clone();
        let legacy = metadata.to_string();
        let mut text = issue.clone();
        text["id"] = serde_json::json!("kit-old");
        text["metadata"] = serde_json::json!(legacy);
        let mut missing = issue.clone();
        missing["id"] = serde_json::json!("kit-new");
        missing.as_object_mut().unwrap().remove("metadata");
        let null = make_issue_line("kit-null");
        let list = format!("[{issue},{text},{missing},{null}]");
        let export = format!("{issue}\n{text}\n{missing}\n{null}");
        for rows in [
            parse_issues_tolerant(&list, "test").unwrap(),
            parse_issues_jsonl_tolerant(&export, "test").unwrap(),
        ] {
            let issues: Vec<_> = rows.into_iter().map(transform_issue).collect();
            assert_eq!(issues.len(), 4);
            assert_eq!(issues[0].id, "kit-guq");
            assert_eq!(issues[0].status, "review");
            assert_eq!(issues[0].metadata.as_ref(), Some(&legacy));
            assert_eq!(issues[1].metadata.as_ref(), Some(&legacy));
            assert!(issues[2].metadata.is_none());
            assert!(issues[3].metadata.is_none());
        }
    }

    #[test]
    fn estimate_minutes_survive_list_export_and_show() {
        let mut issue: serde_json::Value = serde_json::from_str(&make_issue_line("lab-1")).unwrap();
        issue.as_object_mut().unwrap().remove("estimate");
        for field in [None, Some("estimate"), Some("estimated_minutes")] {
            let mut row = issue.clone();
            if let Some(key) = field {
                row[key] = serde_json::json!(45);
            }
            let expected = field.map(|_| 45);
            let array = format!("[{row}]");
            for rows in [
                parse_issues_tolerant(&array, "list").unwrap(),
                parse_issues_jsonl_tolerant(&row.to_string(), "export").unwrap(),
            ] {
                assert_eq!(transform_issue(rows.into_iter().next().unwrap()).estimate_minutes, expected);
            }
            assert_eq!(parse_shown_issue(&array).unwrap().unwrap().estimate_minutes, expected);
        }
    }

    #[test]
    fn issue_types_survive_list_export_and_show_with_all_metadata_formats() {
        for name in ["decision", "proposal", "Unknown-Case", "bug"] {
            let mut issue: serde_json::Value = serde_json::from_str(&make_issue_line("lab-1")).unwrap();
            issue["issue_type"] = serde_json::json!(name);
            for metadata in [
                Some(serde_json::json!({"key": 1})),
                Some(serde_json::json!("legacy")),
                Some(serde_json::Value::Null),
                None,
            ] {
                if let Some(value) = metadata {
                    issue["metadata"] = value;
                } else {
                    issue.as_object_mut().unwrap().remove("metadata");
                }
                let object = issue.to_string();
                let array = format!("[{object}]");
                for rows in [
                    parse_issues_tolerant(&array, "list").unwrap(),
                    parse_issues_jsonl_tolerant(&object, "export").unwrap(),
                ] {
                    assert_eq!(rows.len(), 1);
                    assert_eq!(transform_issue(rows.into_iter().next().unwrap()).issue_type, name);
                }
                for output in [&array, &object] {
                    assert_eq!(parse_shown_issue(output).unwrap().unwrap().issue_type, name);
                }
            }
        }
    }

    #[test]
    fn missing_or_blank_issue_type_is_a_read_error_not_a_task_or_not_found() {
        let mut issue: serde_json::Value = serde_json::from_str(&make_issue_line("lab-invalid")).unwrap();
        issue.as_object_mut().unwrap().remove("issue_type");
        for value in [None, Some(""), Some("  ")] {
            if let Some(name) = value {
                issue["issue_type"] = serde_json::json!(name);
            }
            let object = issue.to_string();
            let array = format!("[{object}]");
            for error in [
                parse_issues_tolerant(&array, "list").unwrap_err(),
                parse_issues_jsonl_tolerant(&object, "export").unwrap_err(),
                parse_shown_issue(&object).unwrap_err(),
                parse_shown_issue(&array).unwrap_err(),
            ] {
                assert!(error.contains("issue_type"), "{error}");
            }
        }
        assert!(parse_shown_issue("[]").unwrap().is_none());
    }

    #[test]
    fn bd_statuses_allows_only_the_custom_list_to_be_omitted() {
        let mut value = serde_json::json!({
            "built_in_statuses": [{"name": "open", "category": "active"}],
        });
        let plain: BdStatusesResponse = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(plain.built_in_statuses[0].name, "open");
        assert!(plain.custom_statuses.is_empty());

        value["custom_statuses"] = serde_json::json!([{"name": "review", "category": "wip"}]);
        let project: BdStatusesResponse = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(project.custom_statuses[0].category, "wip");
        value["custom_statuses"] = serde_json::Value::Null;
        assert!(serde_json::from_value::<BdStatusesResponse>(value).is_err());
        assert!(serde_json::from_str::<BdStatusesResponse>(r#"{"custom_statuses":[]}"#).is_err());
    }

    #[test]
    fn bd_types_requires_named_core_and_system_entries_but_not_custom_types() {
        let mut value = serde_json::json!({
            "core_types": [{"name": "decision", "description": "A decision"}],
            "system_types": [{"name": "gate"}],
        });
        let types: BdTypesResponse = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(types.core_types[0].name, "decision");
        assert_eq!(types.system_types[0].name, "gate");
        assert!(types.custom_types.is_empty());
        value["custom_types"] = serde_json::json!(["proposal"]);
        let types: BdTypesResponse = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(types.custom_types, ["proposal"]);
        value["system_types"] = serde_json::json!(["gate"]);
        assert!(serde_json::from_value::<BdTypesResponse>(value).is_err());
    }

    #[test]
    fn bd_failure_reports_rejection_or_exit_status() {
        let json = r#"{"error":"1 failed","failed":[{"error":"--notes would replace existing notes"}]}"#;
        assert_eq!(bd_failure_reason(json, "", "1"), "--notes would replace existing notes");
        assert_eq!(bd_failure_reason(r#"{"error":"invalid"}"#, "", "1"), "invalid");
        assert_eq!(bd_failure_reason("", "denied\n", "1"), "denied");
        assert_eq!(bd_failure_reason("", "", "1"), "bd command failed with status: 1");
    }

    #[test]
    fn schema_consent_preserves_both_versions_in_either_stream() {
        let refusal = r#"{"error":"upgrade required","migrate_consent":{"current_version":66,"required_version":74,"human_decision_required":true}}"#;
        for (out, err) in [(refusal, ""), ("", refusal)] {
            assert_eq!(bd_failure_reason(out, err, "1"), "MIGRATE_CONSENT:66:74");
        }
    }

    #[test]
    fn server_dolt_metadata_needs_no_local_database() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("metadata.json");
        fs::write(&path, r#"{"backend":"dolt","dolt_mode":"server","dolt_database":"lab"}"#).unwrap();
        assert!(has_dolt_metadata(tmp.path()));
        fs::write(&path, r#"{"backend":"dolt"}"#).unwrap();
        assert!(!has_dolt_metadata(tmp.path()));
        fs::create_dir_all(tmp.path().join("dolt/lab/.dolt")).unwrap();
        assert!(has_dolt_metadata(tmp.path()));
    }

    #[test]
    fn conversion_rejects_unknown_paths_and_dolt_even_with_jsonl() {
        assert!(migration_path(None).is_err());
        assert!(migration_path(Some(".".into())).is_err());
        for marker in ["dolt", "dolt/project/.dolt", ".dolt", "embeddeddolt"] {
            let tmp = tempfile::tempdir().unwrap();
            let dir = tmp.path().join(".beads");
            let storage = dir.join(marker);
            std::fs::create_dir_all(&storage).unwrap();
            let control = storage.join("control");
            std::fs::write(&control, "keep").unwrap();
            std::fs::write(dir.join("issues.jsonl"), "{}").unwrap();
            let err = migrate_legacy(tmp.path(), "must-not-run", true).unwrap_err();
            assert!(err.contains("Cannot confirm legacy"));
            assert_eq!(std::fs::read_to_string(control).unwrap(), "keep");
        }
    }

    #[cfg(unix)]
    #[test]
    fn legacy_conversion_stops_at_unsupported_flags_or_first_refusal() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let dir = root.join(".beads");
        std::fs::create_dir(&dir).unwrap();
        let jsonl = dir.join("issues.jsonl");
        std::fs::write(&jsonl, r#"{"id":"test-1"}"#).unwrap();
        let cli = root.join("bd");
        for (flags, calls) in [("--yes", "migrate --help\n"),
            ("--to-dolt\n--yes", "migrate --help\nmigrate --to-dolt --yes\n")] {
            std::fs::write(root.join("calls"), "").unwrap();
            std::fs::write(&cli, format!(r#"#!/bin/sh
echo "$*" >> calls
if [ "$2" = "--help" ]; then echo '{flags}'; exit 0; fi
echo refused >&2
exit 1
"#)).unwrap();
            std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o700)).unwrap();
            assert!(migrate_legacy(root, cli.to_str().unwrap(), true).is_err());
            assert_eq!(std::fs::read_to_string(root.join("calls")).unwrap(), calls);
            assert_eq!(std::fs::read_to_string(&jsonl).unwrap(), r#"{"id":"test-1"}"#);
        }
    }

    #[test]
    fn deferral_guards_require_both_expected_fields_only_for_deferral() {
        let guards = |json| deferral_guards(&serde_json::from_str(json).unwrap());
        assert!(guards(r#"{"title":"edited"}"#).unwrap().is_empty());
        assert!(guards(r#"{"status":"deferred"}"#).is_err());
        assert!(guards(r#"{"status":"deferred","expectedClaim":{"status":"","assignee":""}}"#).is_err());
        assert_eq!(guards(r#"{"status":"deferred","expectedClaim":{"status":"open","assignee":""}}"#).unwrap(),
            ["--if-status=open", "--if-assignee="]);
        assert_eq!(guards(r#"{"status":"deferred","assignee":"edited","expectedClaim":{"status":"in_progress","assignee":"Alice"}}"#).unwrap(),
            ["--if-status=in_progress", "--if-assignee=Alice"]);
    }

    #[test]
    fn confirm_update_requires_the_requested_issue() {
        let issue = make_issue_line("lab-1");
        let direct = confirm_update("lab-1", issue.clone(), None, || panic!("unexpected show")).unwrap();
        assert_eq!(direct.id, "lab-1");
        let read = confirm_update("lab-1", String::new(), Some("Test lab-1"), || {
            Ok(format!("[{issue}]"))
        }).unwrap();
        assert!(confirm_update("lab-1", String::new(), Some("Edited"), || Ok(issue)).is_err());
        assert_eq!(read.id, "lab-1");
        for missing in ["", "[]", "null", &make_issue_line("lab-2")] {
            assert!(confirm_update("lab-1", String::new(), None, || Ok(missing.into())).is_err());
        }
        assert!(confirm_update("lab-1", String::new(), None, || Err("denied".into())).is_err());
    }

    fn make_issue_line(id: &str) -> String {
        format!(
            r#"{{"id":"{id}","title":"Test {id}","description":null,"status":"open","priority":3,"issue_type":"task","owner":null,"assignee":null,"labels":null,"created_at":"2024-01-01T00:00:00Z","created_by":null,"updated_at":"2024-01-01T00:00:00Z","closed_at":null,"started_at":null,"close_reason":null,"blocked_by":null,"blocks":null,"comments":null,"external_ref":null,"estimate":null,"design":null,"acceptance_criteria":null,"notes":null,"parent":null,"dependents":null,"dependencies":null,"dependency_count":null,"dependent_count":null,"metadata":null,"spec_id":null,"comment_count":null}}"#,
            id = id
        )
    }

    fn make_issue_line_with_type(id: &str, type_val: &str) -> String {
        format!(
            r#"{{"_type":"{type_val}","id":"{id}","title":"Test","description":null,"status":"open","priority":3,"issue_type":"task","owner":null,"assignee":null,"labels":null,"created_at":"2024-01-01T00:00:00Z","created_by":null,"updated_at":"2024-01-01T00:00:00Z","closed_at":null,"started_at":null,"close_reason":null,"blocked_by":null,"blocks":null,"comments":null,"external_ref":null,"estimate":null,"design":null,"acceptance_criteria":null,"notes":null,"parent":null,"dependents":null,"dependencies":null,"dependency_count":null,"dependent_count":null,"metadata":null,"spec_id":null,"comment_count":null}}"#,
            type_val = type_val,
            id = id
        )
    }

    #[test]
    fn test_parse_issues_jsonl_tolerant_mixed_input() {
        // 3 valid issues + 1 memory record + 1 malformed + 1 empty line → 3 issues
        let lines = vec![
            make_issue_line("issue-1"),
            make_issue_line("issue-2"),
            // memory record — should be filtered by whitelist
            r#"{"_type":"memory","id":"mem-1","content":"some note","created_at":"2024-01-01T00:00:00Z"}"#.to_string(),
            make_issue_line("issue-3"),
            // malformed JSON — should be skipped
            "{ this is not valid json".to_string(),
            // empty line — should be skipped
            "".to_string(),
        ];
        let output = lines.join("\n");

        let result = parse_issues_jsonl_tolerant(&output, "test").unwrap();
        assert_eq!(result.len(), 3, "Expected 3 issues, got {}", result.len());
        let ids: Vec<&str> = result.iter().map(|i| i.id.as_str()).collect();
        assert!(ids.contains(&"issue-1"));
        assert!(ids.contains(&"issue-2"));
        assert!(ids.contains(&"issue-3"));
    }

    #[test]
    fn test_parse_issues_jsonl_tolerant_type_issue_whitelisted() {
        // Records with explicit _type: "issue" must be accepted
        let line = make_issue_line_with_type("issue-typed", "issue");
        let result = parse_issues_jsonl_tolerant(&line, "test").unwrap();
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].id, "issue-typed");
    }

    #[test]
    fn test_parse_issues_jsonl_tolerant_empty_output() {
        let result = parse_issues_jsonl_tolerant("", "test").unwrap();
        assert_eq!(result.len(), 0);

        let result_whitespace = parse_issues_jsonl_tolerant("   \n  \n  ", "test").unwrap();
        assert_eq!(result_whitespace.len(), 0);
    }

    // -------------------------------------------------------------------------
    // apply_list_filters
    // -------------------------------------------------------------------------

    #[test]
    fn merge_slot_requires_consistent_check_results() {
        let check = |fields: &str| parse_merge_slot(&format!(r#"{{"id":"a-merge-slot",{fields}}}"#));
        assert_eq!(check(r#""available":false,"error":"not found""#), Ok(MergeSlot::Missing));
        assert_eq!(check(r#""available":true,"holder":null"#), Ok(MergeSlot::Free));
        assert_eq!(check(r#""available":false,"holder":"A""#), Ok(MergeSlot::Held { holder: "A".into() }));
        for fields in [r#""available":true,"holder":"A""#, r#""available":false,"holder":" ""#,
            r#""available":false,"error":"denied""#, r#""available":false"#] {
            assert!(check(fields).is_err());
        }
        assert!(parse_merge_slot("{}").is_err());
        assert!(tauri::async_runtime::block_on(bd_merge_slot(".".into())).is_err());
    }

    #[test]
    fn incomplete_owner_list_is_not_a_confirmed_total() {
        let bad = r#"{"issue_type":"task","id":"broken"}"#;
        let output = format!("[{},{}]", make_issue_line("a"), bad);
        let parsed = parse_issues_tolerant(&output, "test").unwrap();
        assert_eq!(parsed.len(), 1);
        assert!(transform_issue(parsed[0].clone()).list_incomplete);
        assert!(parse_issues_tolerant(&format!("[{bad}]"), "test").is_err());
    }

    #[test]
    fn old_cached_issue_and_fresh_claim() {
        let mut row: BdRawIssue = serde_json::from_str(&make_issue_line("a")).unwrap();
        assert!(transform_issue(row.clone()).lease_expires_at.is_none());
        row.heartbeat_at = Some("2026-01-02T03:04:05Z".into());
        row.lease_expires_at = Some("2026-01-02T03:09:05Z".into());
        let issue = serde_json::to_value(transform_issue(row)).unwrap();
        assert_eq!(issue["heartbeatAt"], "2026-01-02T03:04:05Z");
        assert_eq!(issue["leaseExpiresAt"], "2026-01-02T03:09:05Z");
    }

    #[test]
    fn only_elapsed_scheduled_deferrals_need_a_second_list_after_ready() {
        let now = "2026-01-01T10:00:00Z".parse::<chrono::DateTime<chrono::Utc>>().unwrap();
        let mut row = make_raw_issue("a-1", "deferred", "task", 1, None);
        let needs_refresh = |row: &BdRawIssue| has_elapsed_deferral(std::slice::from_ref(row), now);
        assert!(!needs_refresh(&row));
        row.defer_until = Some("2026-01-01T15:00:01+05:00".into());
        assert!(!needs_refresh(&row));
        row.defer_until = Some("2026-01-01T15:00:00+05:00".into());
        assert!(needs_refresh(&row));
        row.status = "open".into();
        assert!(!needs_refresh(&row));
    }

    #[test]
    fn date_commands_are_independent_and_reject_past_deferral() {
        let args = |action: DateAction| action.command("a-1").unwrap();
        assert_eq!(args(DateAction::ClearDue).1, ["a-1", "--due="]);
        assert_eq!(args(DateAction::Indefinite).1, ["a-1", "--status=deferred", "--defer="]);
        assert_eq!(args(DateAction::Undefer).0, "undefer");
        let at = "2020-01-01T04:05:00+05:00".to_string();
        assert_eq!(args(DateAction::Due { at: at.clone() }).1[1], format!("--due={at}"));
        assert!(DateAction::Defer { at }.command("a-1").is_err());
        assert!(DateAction::Due { at: "tomorrow".into() }.command("a-1").is_err());
    }

    #[test]
    fn dates_survive_list_and_show_but_pre_date_cache_is_ignored() {
        let mut row = make_raw_issue("a-1", "deferred", "task", 1, None);
        row.due_at = Some("2026-01-02T00:00:00Z".into());
        row.defer_until = Some("2026-01-01T00:00:00Z".into());
        let output = serde_json::to_string(&[row.clone()]).unwrap();
        let shown = parse_shown_issue(&output).unwrap().unwrap();
        let listed = transform_issue(parse_issues_tolerant(&output, "test").unwrap().remove(0));
        for issue in [shown, listed] {
            assert_eq!(issue.due_at, row.due_at);
            assert_eq!(issue.defer_until, row.defer_until);
        }
        assert!(serde_json::from_str::<PollCacheFile>(r#"{"open_issues":[],"closed_issues":[],"gate_aware_ready_issues":[]}"#).is_err());
    }

    fn make_raw_issue(id: &str, status: &str, issue_type: &str, priority: i32, assignee: Option<&str>) -> BdRawIssue {
        BdRawIssue {
            gates: None, await_type: None, await_id: None, timeout: None,
            id: id.to_string(),
            title: format!("Issue {}", id),
            description: None,
            status: status.to_string(),
            priority,
            issue_type: issue_type.to_string(),
            owner: None,
            assignee: assignee.map(|s| s.to_string()),
            heartbeat_at: None,
            lease_expires_at: None,
            due_at: None,
            defer_until: None,
            list_incomplete: false,
            labels: None,
            created_at: "2024-01-01T00:00:00Z".to_string(),
            created_by: None,
            updated_at: "2024-01-01T00:00:00Z".to_string(),
            closed_at: None,
            started_at: None,
            close_reason: None,
            blocked_by: None,
            blocks: None,
            comments: None,
            comments_omitted: None,
            external_ref: None,
            estimate: None,
            design: None,
            acceptance_criteria: None,
            notes: None,
            parent: None,
            dependents: None,
            dependencies: None,
            dependency_count: None,
            dependent_count: None,
            metadata: None,
            spec_id: None,
            comment_count: None,
        }
    }

    #[test]
    fn test_apply_list_filters_priority_mapping() {
        // priority P0 → 0, P1 → 1; should keep only P0 issues
        let issues = vec![
            make_raw_issue("a", "open", "task", 0, None),
            make_raw_issue("b", "open", "task", 1, None),
            make_raw_issue("c", "open", "task", 2, None),
        ];

        let options = ListOptions {
            status: None,
            issue_type: None,
            priority: Some(vec!["P0".to_string(), "p1".to_string()]),
            assignee: None,
            include_all: None,
            cwd: None,
        };

        let result = apply_list_filters(issues, &options);
        assert_eq!(result.len(), 2);
        let ids: Vec<&str> = result.iter().map(|i| i.id.as_str()).collect();
        assert!(ids.contains(&"a"));
        assert!(ids.contains(&"b"));
        assert!(!ids.contains(&"c"));
    }

    #[test]
    fn test_apply_list_filters_status() {
        let issues = vec![
            make_raw_issue("a", "open", "task", 3, None),
            make_raw_issue("b", "in_progress", "task", 3, None),
            make_raw_issue("c", "closed", "task", 3, None),
        ];

        let options = ListOptions {
            status: Some(vec!["open".to_string(), "in_progress".to_string()]),
            issue_type: None,
            priority: None,
            assignee: None,
            include_all: None,
            cwd: None,
        };

        let result = apply_list_filters(issues, &options);
        assert_eq!(result.len(), 2);
        let ids: Vec<&str> = result.iter().map(|i| i.id.as_str()).collect();
        assert!(!ids.contains(&"c"));
    }

    #[test]
    fn test_apply_list_filters_no_filters_passes_all() {
        let issues = vec![
            make_raw_issue("a", "open", "task", 3, None),
            make_raw_issue("b", "closed", "bug", 1, Some("user1")),
        ];

        let options = ListOptions {
            status: None,
            issue_type: None,
            priority: None,
            assignee: None,
            include_all: None,
            cwd: None,
        };

        let result = apply_list_filters(issues, &options);
        assert_eq!(result.len(), 2);
    }

    // =========================================================================
    // transform_issue dependencies
    // =========================================================================

    /// Helper: make a BdRawIssue with explicit status, optional dependencies.
    fn make_issue_with_deps(
        id: &str,
        status: &str,
        dependencies: Option<Vec<BdRawDependency>>,
    ) -> BdRawIssue {
        BdRawIssue {
            gates: None, await_type: None, await_id: None, timeout: None,
            id: id.to_string(),
            title: format!("Issue {id}"),
            description: None,
            status: status.to_string(),
            priority: 3,
            issue_type: "task".to_string(),
            owner: None,
            assignee: None,
            heartbeat_at: None,
            lease_expires_at: None,
            due_at: None,
            defer_until: None,
            list_incomplete: false,
            labels: None,
            created_at: "2024-01-01T00:00:00Z".to_string(),
            created_by: None,
            updated_at: "2024-01-01T00:00:00Z".to_string(),
            closed_at: None,
            started_at: None,
            close_reason: None,
            blocked_by: None,
            blocks: None,
            comments: None,
            comments_omitted: None,
            external_ref: None,
            estimate: None,
            design: None,
            acceptance_criteria: None,
            notes: None,
            parent: None,
            dependents: None,
            dependencies,
            dependency_count: None,
            dependent_count: None,
            metadata: None,
            spec_id: None,
            comment_count: None,
        }
    }

    /// bd list format: type=blocks with issue_id + depends_on_id.
    fn make_blocks_dep_list(issue_id: &str, depends_on_id: &str) -> BdRawDependency {
        BdRawDependency {
            issue_type: None, description: None, close_reason: None, status: None,
            await_type: None, await_id: None, timeout: None,
            id: None,
            issue_id: Some(issue_id.to_string()),
            depends_on_id: Some(depends_on_id.to_string()),
            dependency_type: Some("blocks".to_string()),
            created_at: None,
            created_by: None,
        }
    }

    /// bd show format: type=blocks with id of the blocker.
    fn make_blocks_dep_show(blocker_id: &str) -> BdRawDependency {
        BdRawDependency {
            issue_type: None, description: None, close_reason: None, status: None,
            await_type: None, await_id: None, timeout: None,
            id: Some(blocker_id.to_string()),
            issue_id: None,
            depends_on_id: None,
            dependency_type: Some("blocks".to_string()),
            created_at: None,
            created_by: None,
        }
    }

    #[test]
    fn list_joins_closed_gates_before_partitioning_without_guessing_from_titles() {
        let mut task = make_raw_issue("t", "open", "task", 2, None);
        task.dependencies = Some(vec![make_blocks_dep_list("t", "g"), make_blocks_dep_list("t", "other")]);
        let mut gate = make_raw_issue("g", "closed", "gate", 2, None);
        gate.await_type = Some("gh:pr".into());
        gate.await_id = Some("42".into());
        gate.close_reason = Some("manual override".into());
        let mut other = make_raw_issue("other", "open", "task", 2, None);
        other.title = "Gate: human".into();
        let mut rows = vec![task, gate, other];
        link_gates(&mut rows);
        let issue = transform_issue(rows.remove(0));
        let gates = issue.gates.unwrap();
        assert_eq!(gates.len(), 1);
        assert_eq!(gates[0].target.as_deref(), Some("42"));
        assert_eq!(gates[0].close_reason.as_deref(), Some("manual override"));
        assert_eq!(gates[0].status.as_deref(), Some("closed"));
        assert_eq!(issue.blocked_by.unwrap(), ["g", "other"]);
    }

    #[test]
    fn test_transform_issue_drops_malformed_depends_on_id_from_blocked_by() {
        let raw = make_issue_with_deps(
            "issue-a",
            "in_progress",
            Some(vec![
                make_blocks_dep_list(
                    "issue-a",
                    "discovered-from:beads-task-issue-tracker-garn",
                ),
                make_blocks_dep_list("issue-a", "open-blocker-1"),
                make_blocks_dep_list("issue-a", ""),
            ]),
        );
        let issue = transform_issue(raw);
        assert_eq!(
            issue.blocked_by.as_deref(),
            Some(vec!["open-blocker-1".to_string()].as_slice()),
            "malformed depends_on_id must be dropped; valid id kept"
        );
    }

    #[test]
    fn test_transform_issue_drops_malformed_show_id_from_blocked_by() {
        let raw = make_issue_with_deps(
            "issue-a",
            "open",
            Some(vec![
                make_blocks_dep_show("discovered-from:x"),
                make_blocks_dep_show("valid-blocker"),
            ]),
        );
        let issue = transform_issue(raw);
        assert_eq!(
            issue.blocked_by.as_deref(),
            Some(vec!["valid-blocker".to_string()].as_slice())
        );
    }

    #[test]
    fn test_transform_issue_filters_malformed_raw_blocked_by() {
        let mut raw = make_issue_with_deps("issue-a", "in_progress", None);
        raw.blocked_by = Some(vec![
            "discovered-from:beads-task-issue-tracker-garn".to_string(),
            "".to_string(),
            "open-2".to_string(),
        ]);
        raw.blocks = Some(vec![
            "discovered-from:x".to_string(),
            "child-1".to_string(),
        ]);
        let issue = transform_issue(raw);
        assert_eq!(
            issue.blocked_by.as_deref(),
            Some(vec!["open-2".to_string()].as_slice())
        );
        assert_eq!(
            issue.blocks.as_deref(),
            Some(vec!["child-1".to_string()].as_slice())
        );
    }

    #[test]
    fn test_transform_issue_malformed_only_blocked_by_is_none() {
        let mut raw = make_issue_with_deps("issue-a", "in_progress", None);
        raw.blocked_by = Some(vec!["discovered-from:garn".to_string()]);
        let issue = transform_issue(raw);
        assert!(issue.blocked_by.is_none());
    }

    #[test]
    fn ready_args_preserve_legacy_clients() {
        assert_eq!(ready_args(Some((1, 3, 4))), ["--limit=0"]);
        assert_eq!(ready_args(Some((1, 4, 0))), ["--limit=0"]);
        assert!(ready_args(Some((0, 49, 6))).is_empty());
        assert!(ready_args(None).is_empty());
    }

    #[test]
    fn supports_legacy_sync_distinguishes_remote_and_unknown_clients() {
        assert_eq!(supports_legacy_sync(Some((0, 49, 6))), Ok(true));
        assert_eq!(supports_legacy_sync(Some((0, 55, 0))), Ok(true));
        assert_eq!(supports_legacy_sync(Some((0, 56, 0))), Ok(false));
        assert_eq!(supports_legacy_sync(Some((1, 3, 4))), Ok(false));
        assert_eq!(supports_legacy_sync(Some((1, 4, 0))), Ok(false));
        assert_eq!(supports_legacy_sync(None), Err("SYNC_CLI_UNKNOWN"));
    }

    // -------------------------------------------------------------------------
    // get_beads_mtime / get_beads_mtime_with_source
    // -------------------------------------------------------------------------

    #[test]
    fn poll_revision_follows_relative_redirect_and_rejects_unknown_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_str().unwrap();
        let dir = tmp.path().join(".beads");
        let target = tmp.path().join("other/.beads");
        assert!(poll_revision(root).is_err());
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("redirect"), "other/.beads\n").unwrap();
        assert!(poll_revision(root).is_err());
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join("issues.jsonl"), "{}").unwrap();
        assert_eq!(poll_beads_dir(root).unwrap(), target.canonicalize().unwrap());
        assert!(matches!(poll_revision(root), Ok(Some(PollRevision::Mtime(_)))));
    }

    /// When `.beads/issues.jsonl` exists, get_beads_mtime returns its mtime
    /// and ignores changes to other files in .beads/.
    #[test]
    fn test_get_beads_mtime_issues_jsonl_is_primary() {
        let tmp = tempfile::TempDir::new().unwrap();
        let beads_dir = tmp.path().join(".beads");
        std::fs::create_dir_all(&beads_dir).unwrap();

        // Create issues.jsonl
        let issues_jsonl = beads_dir.join("issues.jsonl");
        std::fs::write(&issues_jsonl, b"{\"id\":\"abc\",\"title\":\"probe\"}").unwrap();
        let expected_mtime = fs::metadata(&issues_jsonl).unwrap().modified().unwrap();

        // Verify mtime matches issues.jsonl
        let result = get_beads_mtime(&beads_dir);
        assert!(result.is_some(), "Expected Some mtime from issues.jsonl");
        assert_eq!(result.unwrap(), expected_mtime, "mtime should match issues.jsonl stat");

        // Create another file — should NOT change the returned mtime (issues.jsonl stays primary)
        let other = beads_dir.join("manifest.json");
        std::fs::write(&other, b"{\"version\":1}").unwrap();
        let result2 = get_beads_mtime(&beads_dir);
        assert_eq!(result2.unwrap(), expected_mtime, "mtime should still match issues.jsonl, not manifest.json");
    }

    /// source tag is "issues_jsonl" when the file exists, "fallback" when absent.
    #[test]
    fn test_get_beads_mtime_with_source_tag() {
        let tmp = tempfile::TempDir::new().unwrap();
        let beads_dir = tmp.path().join(".beads");
        std::fs::create_dir_all(&beads_dir).unwrap();

        // Without issues.jsonl: source = "fallback"
        let (_, src) = get_beads_mtime_with_source(&beads_dir);
        assert_eq!(src, "fallback");

        // With issues.jsonl: source = "issues_jsonl"
        std::fs::write(beads_dir.join("issues.jsonl"), b"{\"id\":\"abc\"}").unwrap();
        let (_, src2) = get_beads_mtime_with_source(&beads_dir);
        assert_eq!(src2, "issues_jsonl");
    }

    /// Without issues.jsonl, fallback returns Some when beads.db exists (SQLite project).
    #[test]
    fn test_get_beads_mtime_fallback_sqlite_returns_some() {
        let tmp = tempfile::TempDir::new().unwrap();
        let beads_dir = tmp.path().join(".beads");
        std::fs::create_dir_all(&beads_dir).unwrap();

        // No issues.jsonl, but beads.db exists — fallback should find it
        std::fs::write(beads_dir.join("beads.db"), b"SQLite format 3").unwrap();

        let result = get_beads_mtime(&beads_dir);
        assert!(result.is_some(), "Expected Some from fallback when beads.db exists");
    }

    /// When .beads/ dir does not exist at all, returns None.
    #[test]
    fn test_get_beads_mtime_missing_dir_returns_none() {
        let tmp = tempfile::TempDir::new().unwrap();
        let beads_dir = tmp.path().join(".beads"); // does NOT exist

        let result = get_beads_mtime(&beads_dir);
        assert!(result.is_none(), "Expected None when .beads/ does not exist");
    }
}
