use super::*;

/// A blocking Gate, not an ordinary editable dependency. bd reports nanoseconds.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Gate {
    pub id: String,
    pub kind: Option<String>,
    pub status: Option<String>,
    pub description: Option<String>,
    pub close_reason: Option<String>,
    pub target: Option<String>,
    pub created_at: Option<String>,
    pub timeout_ns: Option<i64>,
}

/// List edges contain IDs only. Join before partitioning (including closed gates).
pub(super) fn link_gates(rows: &mut [BdRawIssue]) {
    let index: HashMap<_, _> = rows
        .iter()
        .filter(|r| r.issue_type == "gate")
        .map(|r| {
            (
                r.id.clone(),
                Gate {
                    id: r.id.clone(),
                    kind: r.await_type.clone(),
                    status: Some(r.status.clone()),
                    description: r.description.clone(),
                    close_reason: r.close_reason.clone(),
                    target: r.await_id.clone(),
                    created_at: Some(r.created_at.clone()),
                    timeout_ns: r.timeout,
                },
            )
        })
        .collect();
    for row in rows {
        if row.list_incomplete
            || collection_incomplete(row.dependencies.as_deref(), row.dependency_count)
        {
            continue;
        }
        row.gates = Some(
            row.dependencies
                .iter()
                .flatten()
                .filter(|d| d.dependency_type.as_deref() == Some("blocks"))
                .filter_map(|d| {
                    index
                        .get(d.depends_on_id.as_ref().or(d.id.as_ref())?)
                        .cloned()
                })
                .collect(),
        );
    }
}

pub(super) fn read_shown_gates(row: &mut BdRawIssue) {
    if collection_incomplete(row.dependencies.as_deref(), row.dependency_count) {
        return;
    }
    let mut gates = vec![];
    for dep in row
        .dependencies
        .iter()
        .flatten()
        .filter(|d| d.dependency_type.as_deref() == Some("blocks"))
    {
        let (Some(id), Some(kind)) = (&dep.id, &dep.issue_type) else {
            return;
        };
        if kind == "gate" {
            gates.push(Gate {
                id: id.clone(),
                kind: dep.await_type.clone(),
                status: dep.status.clone(),
                description: dep.description.clone(),
                close_reason: dep.close_reason.clone(),
                target: dep.await_id.clone(),
                created_at: dep.created_at.clone(),
                timeout_ns: dep.timeout,
            });
        }
    }
    row.gates = Some(gates);
}

fn session(state: &Mutex<WatcherState>, cwd: &str) -> Result<u64, String> {
    let watcher = state.lock().map_err(|e| e.to_string())?;
    if watcher.watched_path.as_deref() != Some(cwd) {
        return Err("GATE_PROJECT_CHANGED".into());
    }
    Ok(watcher.watch_session_id)
}

/// A confirmation must cover the exact database and watcher session previewed.
#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub(super) struct CheckScope {
    generation: u64,
    directory: PathBuf,
    id: String,
}

impl CheckScope {
    fn validate(&self, state: &Mutex<WatcherState>, cwd: &str) -> Result<(), String> {
        let current = poll_beads_dir(cwd)?
            .canonicalize()
            .map_err(|e| e.to_string())?;
        if session(state, cwd)? != self.generation || current != self.directory {
            return Err("GATE_PROJECT_CHANGED".into());
        }
        Ok(())
    }
}

pub(super) fn verify(state: &Mutex<WatcherState>, cwd: &str, id: &str) -> Result<(CheckScope, Issue), String> {
    let scope = CheckScope {
        generation: session(state, cwd)?,
        directory: verify_project_context(cwd)?,
        id: id.into(),
    };
    if !is_well_formed_issue_id(id) || id.starts_with('-') {
        return Err("GATE_TARGET".into());
    }
    let issue = parse_shown_issue(&execute_bd("show", &[id.into()], Some(cwd))?)?
        .filter(|i| {
            i.id == id
                && !matches!(
                    i.issue_type.as_str(),
                    "gate" | "event" | "message" | "molecule"
                )
                && !matches!(i.status.as_str(), "closed" | "tombstone")
        })
        .ok_or("GATE_TARGET")?;
    Ok((scope, issue))
}

pub(super) fn run(
    state: &Mutex<WatcherState>,
    scope: &CheckScope,
    cwd: &str,
    command: &str,
    args: &[String],
) -> Result<std::process::Output, String> {
    let result = run_bd(command, args, Some(cwd), || scope.validate(state, cwd));
    if command != "gate check" || !args.iter().any(|a| a == "--dry-run") {
        POLL_MEMO.lock().unwrap().remove(cwd);
        if let Some(path) = poll_cache_path(&hash_path_djb2(cwd)) {
            let _ = fs::remove_file(path);
        }
    }
    result
}

#[derive(Deserialize)]
#[serde(tag = "kind")]
pub(super) enum CreateGate {
    #[serde(rename = "human")]
    Human { reason: String },
    #[serde(rename = "timer")]
    Timer { seconds: u64 },
    #[serde(rename = "gh:run")]
    Run { target: String },
    #[serde(rename = "gh:pr")]
    Pr { target: String },
    #[serde(rename = "bead")]
    Bead { target: String },
}
impl CreateGate {
    fn args(&self, id: &str) -> Result<Vec<String>, String> {
        let (kind, param) = match self {
            Self::Human { reason } if !reason.trim().is_empty() => {
                ("human", format!("--reason={}", reason.trim()))
            }
            Self::Timer { seconds } if (1..=9_223_372_036).contains(seconds) => {
                ("timer", format!("--timeout={seconds}s"))
            }
            Self::Run { target } | Self::Pr { target }
                if target.parse::<u64>().is_ok_and(|n| n > 0)
                    && target.bytes().all(|c| c.is_ascii_digit()) =>
            {
                (
                    if matches!(self, Self::Run { .. }) {
                        "gh:run"
                    } else {
                        "gh:pr"
                    },
                    format!("--await-id={target}"),
                )
            }
            Self::Bead { target }
                if !target.is_empty()
                    && target != id
                    && !target.starts_with('-')
                    && !target.contains(char::is_whitespace) =>
            {
                ("bead", format!("--await-id={target}"))
            }
            _ => return Err("GATE_INPUT".into()),
        };
        Ok(vec![
            format!("--blocks={id}"),
            format!("--type={kind}"),
            param,
        ])
    }
}

#[tauri::command]
pub(super) async fn bd_gate_create(
    state: tauri::State<'_, Mutex<WatcherState>>,
    cwd: String,
    id: String,
    input: CreateGate,
) -> Result<String, String> {
    let args = input.args(&id)?;
    let (scope, _) = verify(&state, &cwd, &id)?;
    let stdout = bd_stdout(run(&state, &scope, &cwd, "gate create", &args)?)?;
    let created: BdRawIssue = serde_json::from_str(&stdout).map_err(|e| e.to_string())?;
    if created.issue_type != "gate" || created.id.is_empty() {
        return Err("GATE_UNKNOWN".into());
    }
    Ok(created.id)
}

fn resolve_args(
    issue: &Issue,
    gate_id: &str,
    kind: &str,
    reason: Option<&str>,
    confirmed: bool,
) -> Result<Vec<String>, String> {
    let valid = issue.gates.iter().flatten().any(|g| {
        g.id == gate_id && g.status.as_deref() == Some("open") && g.kind.as_deref() == Some(kind)
    });
    if !valid || !confirmed || gate_id.starts_with('-') || !is_well_formed_issue_id(gate_id) {
        return Err("GATE_TARGET".into());
    }
    match (kind, reason.map(str::trim)) {
        ("human", None) => Ok(vec![gate_id.into()]),
        ("timer" | "gh:pr" | "gh:run" | "bead", Some(text)) if !text.is_empty() => {
            Ok(vec![gate_id.into(), format!("--reason={text}")])
        }
        _ => Err("GATE_INPUT".into()),
    }
}

#[tauri::command]
pub(super) async fn bd_gate_resolve(
    state: tauri::State<'_, Mutex<WatcherState>>,
    cwd: String,
    id: String,
    gate_id: String,
    kind: String,
    reason: Option<String>,
    confirmed: bool,
) -> Result<(), String> {
    let (scope, issue) = verify(&state, &cwd, &id)?;
    let args = resolve_args(&issue, &gate_id, &kind, reason.as_deref(), confirmed)?;
    bd_stdout(run(&state, &scope, &cwd, "gate resolve", &args)?)?;
    if let Some(reason) = reason {
        let output = execute_bd("show", &[gate_id.clone()], Some(&cwd))?;
        let rows: Vec<BdRawIssue> = serde_json::from_str(&output).map_err(|e| e.to_string())?;
        if !rows.iter().any(|r| {
            r.id == gate_id
                && r.status == "closed"
                && r.close_reason.as_deref() == Some(reason.trim())
        }) {
            return Err("GATE_UNKNOWN".into());
        }
    }
    Ok(())
}

#[derive(Deserialize, Serialize)]
struct Summary {
    checked: u64,
    resolved: u64,
    errors: u64,
    escalated: u64,
    dry_run: bool,
}
#[derive(Serialize)]
pub(super) struct CheckResult {
    scope: CheckScope,
    summary: Summary,
    details: String,
    diagnostics: String,
    failed: bool,
}

/// Both versions print text before JSON. 1.4 also exits nonzero for partial success.
fn parse_check(
    scope: CheckScope,
    stdout: &str,
    stderr: &str,
    failed: bool,
    dry_run: bool,
) -> Result<CheckResult, String> {
    for (offset, _) in stdout.rmatch_indices('{') {
        if let Ok(summary) = serde_json::from_str::<Summary>(&stdout[offset..]) {
            if summary.dry_run == dry_run && (!failed || summary.errors > 0) {
                return Ok(CheckResult {
                    scope,
                    summary,
                    details: stdout[..offset].trim().into(),
                    diagnostics: stderr.trim().into(),
                    failed,
                });
            }
        }
    }
    Err(format!("GATE_UNKNOWN: {stderr}\n{stdout}"))
}

#[tauri::command]
pub(super) async fn bd_gate_check(
    state: tauri::State<'_, Mutex<WatcherState>>,
    cwd: String,
    id: String,
    dry_run: bool,
    confirmed: bool,
    preview: Option<CheckScope>,
) -> Result<CheckResult, String> {
    if dry_run == confirmed {
        return Err("GATE_INPUT".into());
    }
    let (scope, _) = verify(&state, &cwd, &id)?;
    if confirmed && preview.as_ref() != Some(&scope) {
        return Err("GATE_PROJECT_CHANGED".into());
    }
    let mut args = vec!["--limit=100".into()];
    if dry_run {
        args.push("--dry-run".into());
    }
    let output = run(&state, &scope, &cwd, "gate check", &args)?;
    parse_check(
        scope,
        &String::from_utf8_lossy(&output.stdout),
        &String::from_utf8_lossy(&output.stderr),
        !output.status.success(),
        dry_run,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mixed() -> Issue {
        parse_shown_issue(r#"[{"id":"t","title":"task","issue_type":"task","status":"open","priority":2,"created_at":"then","updated_at":"now","dependencies":[
          {"id":"g1","issue_type":"gate","await_type":"human","status":"open","dependency_type":"blocks","description":"Review"},
          {"id":"g2","issue_type":"gate","await_type":"timer","timeout":1000000000,"status":"open","dependency_type":"blocks"},
          {"id":"g3","issue_type":"gate","await_type":"timer","status":"closed","dependency_type":"blocks","close_reason":"exception"},
          {"id":"other","issue_type":"task","title":"Gate: human","dependency_type":"blocks"},
          {"id":"related","issue_type":"gate","dependency_type":"related"}
        ]}]"#).unwrap().unwrap()
    }

    #[test]
    fn show_distinguishes_gate_blocks_from_titles_and_relations() {
        let issue = mixed();
        let gates = issue.gates.unwrap();
        assert_eq!(gates.len(), 3);
        assert_eq!(gates[2].close_reason.as_deref(), Some("exception"));
        assert_eq!(gates[0].description.as_deref(), Some("Review"));
        assert_eq!(gates[1].timeout_ns, Some(1_000_000_000));
        assert_eq!(issue.blocked_by.unwrap(), ["g1", "g2", "g3", "other"]);
    }

    #[test]
    fn resolve_requires_confirmed_current_link_type_and_nonblank_override() {
        let mut issue = mixed();
        assert_eq!(
            resolve_args(&issue, "g1", "human", None, true).unwrap(),
            ["g1"]
        );
        assert_eq!(
            resolve_args(&issue, "g2", "timer", Some(" override "), true).unwrap(),
            ["g2", "--reason=override"]
        );
        assert!(resolve_args(&issue, "g1", "human", None, false).is_err());
        assert!(resolve_args(&issue, "g2", "human", None, true).is_err());
        assert!(resolve_args(&issue, "g2", "timer", Some(" \n"), true).is_err());
        assert!(resolve_args(&issue, "other", "human", None, true).is_err());
        issue.gates.as_mut().unwrap()[0].status = Some("closed".into());
        assert!(resolve_args(&issue, "g1", "human", None, true).is_err());
    }

    #[test]
    fn mixed_check_handles_errors_on_both_exit_codes_without_claiming_writes() {
        let stdout = "would resolve {a}\n{\"checked\":2,\"resolved\":1,\"errors\":1,\"dry_run\":true,\"escalated\":0}";
        let scope = || CheckScope {
            generation: 1,
            directory: "/project/.beads".into(),
            id: "t".into(),
        };
        for failed in [false, true] {
            let result = parse_check(scope(), stdout, "gh denied", failed, true).unwrap();
            assert_eq!(result.details, "would resolve {a}");
            assert_eq!(result.diagnostics, "gh denied");
            assert!(result.summary.dry_run);
            assert!(parse_check(scope(), stdout, "", failed, false).is_err());
        }
        assert!(parse_check(scope(), "missing summary", "", false, true).is_err());
    }

    #[test]
    fn creation_rejects_bad_inputs_and_passes_data_as_single_arguments() {
        for input in [
            CreateGate::Human { reason: " ".into() },
            CreateGate::Timer { seconds: 0 },
            CreateGate::Run { target: " ".into() },
            CreateGate::Pr {
                target: "-1".into(),
            },
            CreateGate::Bead { target: "t".into() },
        ] {
            assert!(input.args("t").is_err());
        }
        assert_eq!(
            CreateGate::Human {
                reason: "ask someone".into()
            }
            .args("t")
            .unwrap(),
            ["--blocks=t", "--type=human", "--reason=ask someone"]
        );
        assert_eq!(
            CreateGate::Timer { seconds: 60 }.args("t").unwrap()[2],
            "--timeout=60s"
        );
    }

    #[test]
    fn preview_scope_rejects_restarted_watcher_and_retargeted_redirect() {
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().to_str().unwrap();
        for name in [".beads", "a/.beads", "b/.beads"] {
            fs::create_dir_all(dir.path().join(name)).unwrap();
        }
        let redirect = dir.path().join(".beads/redirect");
        fs::write(&redirect, "a/.beads").unwrap();
        let state = Mutex::new(WatcherState::default());
        state.lock().unwrap().watched_path = Some(cwd.into());
        let scope = CheckScope {
            generation: 0,
            directory: poll_beads_dir(cwd).unwrap(),
            id: "t".into(),
        };
        assert!(scope.validate(&state, cwd).is_ok());
        fs::write(&redirect, "b/.beads").unwrap();
        assert!(scope.validate(&state, cwd).is_err());
        fs::write(&redirect, "a/.beads").unwrap();
        state.lock().unwrap().watch_session_id += 1;
        assert!(scope.validate(&state, cwd).is_err());
    }

    #[test]
    fn former_project_is_not_admitted() {
        let state = Mutex::new(WatcherState::default());
        assert!(session(&state, ".").is_err());
        state.lock().unwrap().watched_path = Some("/new".into());
        assert!(session(&state, "/old").is_err());
        assert!(session(&state, "/new").is_ok());
    }
}
