---
title: 'Keep Beads issues with structured metadata'
type: bugfix
ticket: ''
created: '2026-12-19'
status: built
baseline_revision: '0a3ebcdc149626ee70e3be7bfedda7e8b001e7b1'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The tracker drops kit-guq and other issues when Beads returns metadata as an object rather than a string.
**Approach:** Normalize structured metadata when reading BdRawIssue, preserving existing string and absent values and the UI contract. Both JSON list and JSONL export must retain these issues without changing project data or filters.

</frozen-after-approval>

## Implementation Notes

One shared Rust input field covers both formats; no UI changes required.
В src-tauri/src/lib.rs объект преобразуется в JSON-текст, строка остаётся без изменений. Временная проверка выгрузки: `kit-guq present; 46 issues retained` (код 0). Снимок и временный тест удалены.
`cargo test --manifest-path src-tauri/Cargo.toml --lib`: `32 passed; 0 failed` (код 0).
`cargo check --manifest-path src-tauri/Cargo.toml`: `Finished dev profile` (код 0).

## Plan Change Log

## Review Triage Log

- low: добавлена запись в CHANGELOG.md по правилам проекта.
- false: локальный .beads.gate.lock виден в рабочей копии, но исключён из коммитов.
- low: результаты проверок записаны на русском с выводом и кодами завершения.

## Verification

- `cargo test --manifest-path src-tauri/Cargo.toml --lib` — verify both formats and legacy values.
- `cargo check --manifest-path src-tauri/Cargo.toml` — expect success.
