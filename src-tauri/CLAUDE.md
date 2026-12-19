# src-tauri/ — Rust backend

Tauri v2 backend: IPC commands, bd CLI bridge, logging, Dolt sync. Frontend lives in `../app/` (Nuxt/Vue).

## bd Version Compatibility

See [bd version compatibility and storage](../docs/tauri.md#bd-version-compatibility).

## Logging (Rust)

Use `log_info!("[context] message")`, `log_error!(...)`, `log_warn!(...)`, `log_debug!(...)` macros — they write directly to the native log. `log_debug!` requires both `LOGGING_ENABLED` and `VERBOSE_LOGGING` env flags.

Full logging rules (frontend + backend + log-file paths): `.claude/rules/logging.md`.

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

See [watcher events, counters and polling](../docs/tauri.md#file-watcher-coalescing).

## AI-Driven UI Testing (Tauri MCP)

Chrome DevTools / Playwright **do not work with Tauri's WKWebView on macOS** — Apple does not implement CDP. To let Claude Code drive the running app (DOM, screenshots, clicks, JS exec, native mac mouse/keyboard), the project ships [`tauri-plugin-mcp`](https://github.com/P3GLEG/tauri-plugin-mcp) gated behind the `dev-mcp` Cargo feature (see `src-tauri/Cargo.toml` `[features]` and `#[cfg(feature = "dev-mcp")]` in `src-tauri/src/lib.rs` `setup()`). `pnpm tauri:dev` passes `--features dev-mcp`; `tauri build` does not, so release binaries omit the plugin.

To use it locally:

1. Install the MCP-server bridge once: `npm i -g tauri-plugin-mcp-server`. Note: this npm package's `bin` is shipped as a JS file with **no shebang**, so we cannot exec it directly — `.mcp.json` invokes it via `node` with the full `index.js` path (already wired).
2. Start the app: `pnpm tauri:dev` (the plugin auto-starts inside the dev binary; the Rust side is configured to bind to literal `/tmp/tauri-mcp.sock` because the npm bridge hard-codes that path and ignores `$TMPDIR`).
3. `.mcp.json` exposes the MCP server (already wired — `command: "node"`, `args: ["/opt/homebrew/lib/node_modules/tauri-plugin-mcp-server/build/index.js"]`). Verify with `claude mcp list` — expect `tauri: ✓ Connected`. If you see `Failed to connect`, check that `/tmp/tauri-mcp.sock` exists (the dev binary creates it at startup).
4. Ask Claude things like: "Take a screenshot of the app", "Click the Type filter and tell me the options", "Read the contents of localStorage key `beads:proj:*`".

Verification examples for upcoming features should prefer this over asking the human to look at the screen.
