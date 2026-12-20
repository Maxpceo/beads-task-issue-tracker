# src-tauri/ — Rust backend

Tauri v2 backend: IPC commands, bd CLI bridge, logging, Dolt sync. Frontend lives in `../app/` (Nuxt/Vue). See [project conventions](../AGENTS.md) for frontend logging, localization and UI.

## bd Version Compatibility

- `parse_bd_version()` identifies the CLI version, not the project storage format. Check flags and JSON responses against the target binary. See the [compatibility audit](../_bmad-output/research-bd-integration/audit.md) for version-specific examples.
- Dolt may run embedded or use a server. Embedded projects can have no `issues.jsonl`, or a stale export. Do not rely on a server process, automatic JSONL import/export or a fixed flush interval.
- Check `bd sync --help` on the target version before relying on `sync`. In bd 1.3.4 it synchronizes with a Dolt remote, not a local JSONL file. Reading a project must not trigger remote synchronization or a schema upgrade.

### bd Backward Compatibility

- Never assume all projects use Dolt — check `project_uses_dolt()` before skipping legacy paths
- Use version-gated helpers in `src-tauri/src/lib.rs` for any feature that depends on a specific bd version
- Validate version-dependent behavior against the target CLI versions defined in [AGENTS.md](../AGENTS.md).

## Logging

Use `log_info!("[context] message")`, `log_error!(...)`, `log_warn!(...)`, `log_debug!(...)` macros — they write directly to the native log. `log_debug!` requires both `LOGGING_ENABLED` and `VERBOSE_LOGGING` env flags.

Log file (per platform), matching `get_log_path()` / tauri-plugin-log:

- **macOS**: `~/Library/Logs/com.beads.manager/beads.log`
- **Linux**: `~/.local/share/com.beads.manager/logs/beads.log`
- **Windows**: `%APPDATA%/com.beads.manager/logs/beads.log`

## Dev Server

**Recommended entry point: `./start-dev.sh`** — wraps `pnpm tauri:dev` with extra cleanup (clears `.nuxt` / `.vite` / `.cache` caches, kills broader zombie patterns inside the project, validates Rust + bd CLI, gives a clear error when port 3133 is held by a foreign project). Use it when restarting after a crash, switching branches, or seeing flaky HMR. Below describes what `pnpm tauri:dev` itself does internally.

`pnpm tauri:dev` runs `scripts/predev.sh` first — automatic pre-flight that:

1. Frees port 3133 if held by a stale Nuxt process from this repo (cwd check via `lsof`). Without this, a zombie Nuxt makes the new one fall back to 3000 while the Tauri webview still loads 3133 → blank window.
2. Kills zombie dev-binary copies, scoped to the full path `$REPO_ROOT/src-tauri/target/debug/beads-issue-tracker`. The installed `/Applications/Beads Task-Issue Tracker.app` is **not** affected — both binaries share the same executable name (`beads-issue-tracker` from the Cargo crate), so a bare `pkill -f "beads-issue-tracker"` would close it.
3. Refuses to act if port 3133 is held by a foreign process — exits with a clear message instead of guessing.

If you ever need to kill the dev binary by hand, scope the match to the full path:

```bash
pkill -f "$(pwd)/src-tauri/target/debug/beads-issue-tracker"
```

## File Watcher Coalescing

The Rust backend coalesces high-frequency filesystem events into infrequent `beads-changed` IPC events before they reach the frontend. Two layers of rate-limiting are applied.

`WatcherState` is a single Tauri-managed mutex with `watch_session_id` and a `project_emit_state` HashMap of `ProjectWatcherEmitState` (session_id, last_emit, pending, flush_scheduled, emitted_batches, suppressed_batches). `watch_session_id` increments on every `start_watching` call; stale flush-threads from prior sessions self-terminate when they see a mismatched `session_id`. Only one project path can be watched at a time — starting a new watch stops the previous one.

### Constants

| Constant / env var | Default | Description |
|--------------------|---------|-------------|
| `WATCHER_DEBOUNCE_INTERVAL_MS` | 1000 ms | `notify_debouncer_mini` accumulates raw OS fs-events for this window before delivering a batch. |
| `WATCHER_MIN_EMIT_INTERVAL_MS_DEFAULT` | 2000 ms | Minimum gap between consecutive `beads-changed` emits. Override via `WATCHER_MIN_EMIT_INTERVAL_MS` env var (floor: 250 ms). |

Net effect: a burst of CLI writes spread over <2 s typically produces **one** `beads-changed` event to the frontend.

### Decision logic

Each debounced batch is processed as follows:

1. **Filter**: `should_process_watcher_event()` accepts only `DebouncedEventKind::Any | AnyContinuous` inside `.beads/`. Excluded: `.dolt/stats/`, `.dolt/tmp/`, `.dolt/.tmp/`, and files ending in `.lock`, `.tmp`, `.swp`, `~`.
2. **Skip** batches without relevant events. For Embedded Dolt, also skip unchanged manifest contents: `bd list` and `bd ready` can rewrite the manifest without changing it.
3. **Emit immediately** if `elapsed_since_last_emit >= min_interval` (or no prior emit this session).
4. **Suppress + schedule flush** otherwise: `pending=true`, `suppressed_batches += 1`, spawn `schedule_pending_watcher_emit()` once (guarded by `flush_scheduled` flag).

### Starvation guard — `schedule_pending_watcher_emit`

A background thread waits with `wait_time` equal to the **remaining `min_interval`** (fallback `wait_time` is 50 ms only when no last_emit is available). When `min_interval` has elapsed and `pending` is still set, it fires `beads-changed` and logs `Delayed coalesced emit`. This guarantees an emit after any finite burst, regardless of how many batches were suppressed.

### Emit semantics

`emit_beads_changed` removes the project's `POLL_MEMO` entry **before** emitting `beads-changed` with `{ path: project_path }`. This invalidates cached data even when a Dolt write leaves the JSONL timestamp unchanged. Events signal a refresh, not a list of individual edits.

### Watch mode

Watch `.beads/` with `notify::RecursiveMode::Recursive` if `project_uses_dolt`, otherwise `notify::RecursiveMode::NonRecursive` (Dolt changes live under `.dolt/` subdirectories; JSONL/SQLite target files sit at `.beads/` root).

For `.beads/redirect`, watch the target directory but keep the selected project path in events and `POLL_MEMO`. The fallback check and memo compare the path and contents of `embeddeddolt/<dolt_database>/.dolt/noms/manifest` before considering any JSONL export.

### beads.log counter legend

All three log lines share the same counter set. Counters are **per-session totals** (reset on each `start_watching` call):

| Counter | Meaning |
|---------|---------|
| `events` | Total OS fs-events in the current debounced batch |
| `relevant` | Events that passed `should_process_watcher_event()` |
| `emitted` | Cumulative successful `beads-changed` emits this session |
| `suppressed` | Cumulative batches held back (min-interval not elapsed) |

Log line examples:

- `Emitted coalesced update` — immediate emit path
- `Suppressed watcher batch` — min-interval not elapsed; flush scheduled
- `Delayed coalesced emit` — starvation-guard fired after cooldown

### Interaction with TS-side cooldown

`notifySelfWrite()` arms `SELF_TRIGGER_COOLDOWN_MS` in `useChangeDetection.ts` after local writes, not after every poll. When a watcher event reaches `onChanged` in `app/pages/index.vue`, it sets `skipMtimeCheck` and calls `requestImmediatePoll()`. The next poll skips its initial `bdCheckChanged()` call. Rust's `bd_poll_data` captures the revision before running the CLI. The post-fetch `bdCheckChanged()` acknowledges legacy timestamps but does not consume concurrent Embedded Dolt changes.

## Tauri MCP

Chrome DevTools / Playwright **do not work with Tauri's WKWebView on macOS** — Apple does not implement CDP. To drive the running app (DOM, screenshots, clicks, JS exec, native mac mouse/keyboard), the project ships [`tauri-plugin-mcp`](https://github.com/P3GLEG/tauri-plugin-mcp) gated behind the `dev-mcp` Cargo feature (see `src-tauri/Cargo.toml` `[features]` and `#[cfg(feature = "dev-mcp")]` in `src-tauri/src/lib.rs` `setup()`). `pnpm tauri:dev` passes `--features dev-mcp`; `tauri build` does not, so release binaries omit the plugin.

To use it locally:

1. Install the MCP-server bridge once: `npm i -g tauri-plugin-mcp-server`. Note: this npm package's `bin` is shipped as a JS file with **no shebang**, so we cannot exec it directly — `.mcp.json` invokes it via `node` with the full `index.js` path (already wired).
2. Start the app: `pnpm tauri:dev` (the plugin auto-starts inside the dev binary; the Rust side is configured to bind to literal `/tmp/tauri-mcp.sock` because the npm bridge hard-codes that path and ignores `$TMPDIR`).
3. `.mcp.json` exposes the MCP server (already wired — `command: "node"`, `args: ["/opt/homebrew/lib/node_modules/tauri-plugin-mcp-server/build/index.js"]`). Verify that `/tmp/tauri-mcp.sock` exists (the dev binary creates it at startup) and that `.mcp.json` points at that `node` + `index.js` command. If the socket is missing, the bridge will fail to connect.

Verification examples for upcoming features should prefer this over asking the human to look at the screen.
