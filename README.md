# Beads Task-Issue Tracker

A lightweight, standalone desktop application for managing [Beads](https://github.com/steveyegge/beads) issues outside of your IDE.

![Beads Task-Issue Tracker](docs/screenshots/app-overview-1.23.0.png)

> **Community Fork** — This is the actively maintained version of Beads Task-Issue Tracker.
> The original author discontinued the project, and this fork continues development to keep the app functional, add new features, and support the Beads community.

## Why This App?

[Beads](https://github.com/steveyegge/beads) is an AI-native issue tracker that stores issues directly in your codebase (in a `.beads` folder). Tracker uses the [`bd` CLI](https://github.com/steveyegge/beads).

> **A human interface for AI-piloted issue tracking**
>
> The Beads CLI (`bd`) is designed for AI agents — they create issues, update statuses, and pilot workflows programmatically. But **humans need visibility and control** over what the AI is doing.
>
> This application lets you **observe** what the AI is driving, and **step in** to edit, correct, or redirect at any point. The workflow is collaborative — the AI pilots through the CLI, and you use this app as your control panel.

Planet57's [vscode-beads extension](https://marketplace.visualstudio.com/items?itemName=planet57.vscode-beads) provides an excellent interface for managing these issues.
However, **VS Code can be resource-intensive**.
If you want to browse and manage your Beads issues without keeping VS Code open, this standalone app is for you.

This project is a reimplementation of the Beads UI as a native desktop app using [Tauri](https://tauri.app/), resulting in:

- **Minimal memory footprint** (~50MB vs VS Code's 500MB+)
- **Fast startup** (instant vs several seconds)
- **Dedicated window** for issue management
- **Works alongside any editor** (Vim, Emacs, JetBrains, etc.)

## Features

### Live Updates

The app watches the project's `.beads` directory for changes made by AI agents or other users. A background check catches missed events. For Embedded Dolt, both checks use the database manifest, even when `issues.jsonl` is missing or out of date. Reading a project does not run remote `bd sync`.

### Dependencies & Relations

- **Add/remove blockers** from the issue preview via a search modal
- **Navigate** to any dependency or relation by clicking its row (short ID + title)
- **Blocked indicator** in the issue table for issues with unresolved blockers
- **Add/remove relations** (`relates-to`, `duplicates`, `supersedes`, `caused-by`, etc.) between any issues, including closed ones
- **Issue relations** supported by `bd`

### Issue history

Open **History** in an issue to see `bd history ID --events` alongside `bd comments ID`, grouped by local day. Expand a change to compare reported fields. Missing patch keys are not deletions. The author is the event actor, not the commit author. Events with matching timestamps have no known relative order.

**Assignments** follows `bd history ID` versions. Consecutive snapshots with the same assignee form one period; unassigning or switching ends it. Returning to a previous assignee starts another period. These are not work durations. The current assignee comes from the card. Click a shortened identifier to copy its full value.

History reads are on demand. Return to **Card** without losing a draft, then reopen a tab to refresh. Errors identify the unavailable source; partial versions do not produce assignment totals.

### Deadlines and deferral

In **Dates**, choose a shortcut or enter a local date and time. Hover over a compact date to see its full timestamp and UTC offset. Deadlines are independent of deferral. Defer until a future time, defer indefinitely, or return to `open` early. Deferring ends an active claim; Tracker does not reclaim the issue. If the status or assignee changes while you edit, the form keeps your draft and asks you to confirm deferral again. A timed return is confirmed by bd, not by the clock alone. If verification fails, refresh before retrying.

**Overdue** replaces the current filters with the dashboard’s matching tasks, including deferred tasks but not closed ones. The count updates as deadlines pass; partial results are marked.

### Gate waits

The table summarizes open Gate conditions under the task title. Details show the linked IDs, states, reasons and targets separately from ordinary blockers. Create a `human` wait with a reason, a `timer` in positive whole seconds, or `gh:run`, `gh:pr` and `bead` waits with a target ID. An expired timer can still be open. Opening or refreshing a task never runs a Gate check or contacts GitHub.

When there are no waits, open **Gate actions** (⋯) to refresh or preview a project check. **Preview project check** explicitly runs `bd gate check --dry-run` (project scope, limit 100) and may contact GitHub. Confirmation runs the check again, including other tasks; the outcome can change. Preview counts are not closures. Human approval targets one open Gate only. Closing an automatic Gate manually bypasses its condition, requires confirmation and saves the reason in bd. After a write, Tracker rereads tasks and Ready. If the result is uncertain, refresh before retrying.

### Core

- **Dashboard**: Visual overview of issues by status, type, and priority
- **Assignees**: The collapsible summary groups tasks before filtering and pagination, excluding closed, hidden and system records. Claims and Merge Slot are read-only. The table shows each claim’s expiry; issue details show the last heartbeat, expiry and full copyable assignee.
- **Issue Management**: Create, edit, close, and comment on issues
- **Epic Hierarchy**: Parent/child relationships with collapsible groups and inline progress bars
- **Multi-Project Support**: Save favorite projects and switch between them instantly

### Attachments

- **Image Attachments**: Attach and preview screenshots directly in issues (thumbnail gallery)
- **Markdown Attachments**: Attach `.md` files with full preview, inline editing, and save workflow
- **Markdown Search**: Find text within markdown previews with match highlighting and navigation (`Cmd/Ctrl+F`)
- **Gallery Navigation**: Browse multiple attached files with arrow keys or buttons

### Filtering & Display

- **Dynamic Status Support**: The editor and both filters use `bd statuses` for the active project. Custom `wip` statuses count as In Progress unless blocked or part of the existing review chain (`inreview`, `simplified`, `reviewed`, `accepted`).
- **Workflow filter derived from bd categories**: The Workflow KPI filter automatically includes every status whose bd category is `active`, `wip`, or `frozen` — so `blocked`, `inreview`, `simplified`, `reviewed`, `accepted`, and any custom `wip` status you define with `bd statuses` are all covered without manual configuration. Click the Workflow KPI card to apply the filter
- **Done KPI card**: A dedicated KPI card shows the count of closed issues. Clicking it filters the table to `status=closed`. Appears in both desktop sidebar and narrow-window layout
- **"Only active" toggle**: A pill-button in the toolbar that narrows the status filter to WIP statuses in one click (`in_progress`, `blocked`, `hooked`, `inreview`, `simplified`, `reviewed`, `accepted`, and any custom `wip` statuses). Toggling it off restores the workflow default. Persists across reload
- **Ready**: The KPI and sidebar show the same issues from `bd ready` after project exclusions. On bd 1.3.4+ the query has no row limit. Click Ready to filter by those IDs instead of status. If the query fails, the dashboard shows an error rather than zero.
- **Status categories**: The In Progress, Deferred and Done cards use the project’s `wip`, `frozen` and `done` categories, including custom statuses.
- **Project issue types**: Both filters and the editor use `bd types`. System records (`message`, `molecule`, `gate`, `event`) remain visible and editable but are excluded from new issue choices and dashboard statistics. Older CLIs keep the eight legacy choices. Existing issues retain unlisted types.
- **Metadata**: Combine top-level field presence and exact, case-sensitive values. The local preview includes hidden issues but excludes system records. Applied conditions narrow the table, global search and Ready results, with matching fields shown in each row. Selecting All or switching projects clears the conditions.
- **Advanced Filters**: Multi-select filters by type, status, priority, labels, and assignee
- **Exact assignee filter**: Select an assignee or Merge Slot holder on the dashboard to clear the current search and inclusion filters and match the full assignee, not the shortened UUID. Global search still bypasses filters, and system records remain browsable.
- **Exclusion Filters**: Hide issues by status, type, priority, label or assignee. The issue list, status counts and In Progress and Blocked sidebar lists use the same project exclusions.
- **Search**: Find issues by `id`, `title`, `description`, `labels`, `workingNotes`, `acceptanceCriteria`, `designNotes`, or `comments` — 8 fields, case-insensitive substring. When the search field is non-empty, active filters and exclusions are bypassed — matching Jira/Linear semantics so any issue is reachable regardless of the current filter state
- **Cmd+K Command Palette**: Global cross-project search (`Cmd+K` / `Ctrl+K`). Linear/VS Code-style overlay that searches all sidebar projects simultaneously — results show id, title, status, priority, and project badges. Selecting a result switches to that project and opens the issue. Full keyboard navigation (↑↓ Enter Esc); errors for individual projects shown as non-blocking badges
- **Column Customization**: Show/hide and configure table columns per project
- **Smart Short IDs**: Common prefix is automatically detected and hidden for readability
- **Collapsible Sections**: All preview sections (description, attachments, dependencies, etc.) are independently collapsible with persistent state

### Bulk & Productivity

- **Multi-Select**: Toggle multi-select mode to select issues individually or all at once
- **Bulk Delete**: Delete multiple selected issues in one operation
- **Multi-Copy Issue IDs**: Hold `Cmd` (macOS) or `Ctrl` (Windows/Linux) and click any copy-ID button — in the QuickList sidebar, the issue table rows, or the issue detail header — to accumulate IDs in a shared clipboard buffer as a comma-separated list. Click an already-selected item to remove it; a plain click resets the buffer and copies a single ID
- **Sortable Columns**: Click any column header to sort (ascending, descending, or clear)
- **Float active tasks to top**: When enabled (default ON), tasks in the `wip` status category (`in_progress`, `inreview`, `simplified`, `reviewed`, `accepted`, and any custom `wip` status) always float above other tasks regardless of the sort column. Toggle in Settings → Display Options
- **Zoom Controls**: Adjust UI scale from 75% to 150% (Alt+Click to reset)

### Notifications

- **Notification Center**: Bell icon in the header opens a macOS-style notification history panel. The last 100 toast notifications are persisted per project (localStorage). Click any entry to open the related issue; an unread count badge appears on the bell icon when there are unseen notifications. Auto-marks all as read on open. Clear All button wipes the history

### Settings & Tools

- **English + Russian UI**: The interface is fully localized in English and Russian. The language is auto-detected from your system (`navigator.language`); you can override it at any time via Settings → Language (Auto / English / Русский). The choice is persisted to `localStorage['beads:locale']` and takes effect immediately without a restart
- **CLI compatibility**: Tracker checks the installed `bd` version before opening a project.
- **Status Color Overrides**: Assign a custom solid color or two-stop gradient to any status badge in Settings. Changes apply instantly across the entire app and are persisted per project. A Reset button returns any badge to its default theme color
- **Theme System**: 4 themes — Classic Light, Classic Dark, Dark Flat, and Neon — with per-theme badge styling, glow effects, and one-click cycling via the header icon
- **Debug Panel**: Live log viewer with auto-refresh, accessible via `Cmd/Ctrl+Shift+L`
- **Database compatibility**: Dolt schema upgrades require an owner decision and a full external backup. Tracker reports the required versions instead of treating the refusal as database damage.
- **Keyboard Shortcuts**: `Cmd/Ctrl+K` (command palette), `Cmd/Ctrl+,` (settings), `Cmd/Ctrl+F` (search in markdown), `Cmd/Ctrl+Shift+L` (debug logs), arrow keys (gallery navigation), `Cmd/Ctrl+click` on any copy-ID button (multi-copy accumulate)

### New in v2.0.0

- **Resizable comment section**: Drag the bottom edge to resize (160-500px), height persisted per project
- **Comment navigation**: Table of contents with quick jump to any comment
- **Dev script**: `./start-dev.sh` — one-command development setup with dependency checks

## How Attachments Work

The Beads CLI has no built-in attachment support. This app implements its own **filesystem-based attachment system** using the `.beads/attachments/` directory as the sole source of truth.

When you attach files to an issue:

1. Files are copied into `.beads/attachments/{issue-id}/`
2. The app detects attachments by scanning the filesystem directory
3. Multiple files (images and markdown) can be attached in a single operation
4. Files are categorized automatically by extension (image, markdown, or external reference)

This means the attachment storage lives inside the `.beads` directory and gets versioned alongside your issues.

> **For developers**: If you want to script attachment creation (e.g., automatically attach files when creating issues), see the detailed technical documentation in **[docs/attachments.md](docs/attachments.md)**.

## Prerequisites

Tracker requires `bd`. If a previous profile selected `br`, the project stays closed until you choose **Use bd**. This choice does not authorize any data migration.

The app detects the installed [Beads CLI](https://github.com/steveyegge/beads) (`bd`) version and adapts its behavior accordingly. Compatibility testing targets the locally installed version and the latest stable release. Older versions may work but are not actively tested.

```bash
# Install bd (check the repo for the latest method)
curl -fsSL https://raw.githubusercontent.com/steveyegge/beads/main/scripts/install.sh | bash
```

Run `bd version` to verify installation. For a new project, run `bd init` in the project directory.

## Installation

### Download

Download the latest release from the [Releases](https://github.com/Maxpceo/beads-task-issue-tracker/releases) page:

- **macOS**: `.dmg` file (Apple Silicon & Intel)
- **Windows**: `.msi` or `.exe` installer
- **Linux**: `.deb` (Debian/Ubuntu) or `.AppImage`

### macOS: First Launch

macOS may block the app because it's not signed with an Apple Developer certificate. To fix this, run:

```bash
xattr -cr /Applications/Beads\ Task-Issue\ Tracker.app
```

Then open the app normally. This only needs to be done once.

### Build from Source

```bash
# Clone the repository
git clone https://github.com/Maxpceo/beads-task-issue-tracker.git
cd beads-task-issue-tracker

# Install dependencies
pnpm install

# Run in development mode (recommended)
./start-dev.sh

# Or run manually
pnpm tauri:dev

# Build for production
pnpm tauri:build
```

## Tech Stack

| Layer | Technology | Description |
|-------|------------|-------------|
| **Desktop** | [Tauri 2](https://tauri.app/) | Rust-based framework for building lightweight native apps |
| **Framework** | [Nuxt 4](https://nuxt.com/) | Vue 3 meta-framework running in SPA mode |
| **UI Components** | [shadcn-vue](https://www.shadcn-vue.com/) | Beautifully designed, accessible component library |
| **Styling** | [TailwindCSS 4](https://tailwindcss.com/) | Utility-first CSS framework |
| **Language** | TypeScript / Rust | Type-safe frontend with Rust backend |

## Related Projects

- [bd Beads](https://github.com/steveyegge/beads) - The AI-native issue tracker by Steve Yegge
- [Beads VS Code Extension](https://marketplace.visualstudio.com/items?itemName=planet57.vscode-beads) - The Planet57 VS Code extension
- [Community Tools](https://github.com/steveyegge/beads/blob/main/docs/COMMUNITY_TOOLS.md) - Other Beads community projects

## Performance

### Automated regression gate

`tests/perf/group-issues.test.ts` runs as part of `pnpm test` and asserts that `groupIssues` (the hot-path that organises issues into epic/child groups) handles a 500-issue fixture (50 epics × 10 children) under **100ms mean** across 50 iterations. If the function regresses to O(n²), mean jumps to ~1000ms and the test fails. The same gate runs in CI on every pull request.

### Manual MCP perf check before merge

The automated gate covers algorithmic regressions in pure logic. SWR cache, IPC roundtrip, and Vue reactivity are **not** visible to it. Before merging a PR that touches `useIssues`, `useBeadsPath`, or any caching layer, run a quick manual check:

1. Start the app: `pnpm tauri:dev`
2. Connect [Tauri MCP](docs/tauri.md#tauri-mcp).
3. Open Project A with a real `.beads` directory (~100+ issues).
4. Switch to Project B (different path).
5. Assess: does the issue list appear **instantly** (< 1s subjective)? If it feels sluggish, check the Debug Panel (`Cmd+Shift+L`) for `[perf:bd_poll_data_cached]` log entries showing IPC timing.

## Contributing

Contributions are welcome! Please feel free to submit issues and pull requests.

We track tasks with Beads (`bd`). See [AGENTS.md](AGENTS.md) for development commands, testing, and project conventions.

## License

[MIT](LICENSE)

---

## Acknowledgments

Originally created by Laurent Chapin ([w3dev33](https://github.com/w3dev33)), who has since moved on to other projects and discontinued maintenance of this repository. Active development is now continued by Maksim Posudevskii ([Maxpceo](https://github.com/Maxpceo)), with earlier agent-assisted work historically done via Claude Code.
