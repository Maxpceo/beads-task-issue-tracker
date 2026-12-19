---
title: 'Обновлять данные встроенного Dolt без обязательного JSONL'
type: bugfix
ticket: 5
created: '2026-12-19'
status: built
baseline_revision: 'dac5a8f5c26290dedadb3e8d5996ddce92fdac66'
route: oneshot
route_source: pinned
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md","docs/tauri.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-09, E02-REQ-10, INV-1, INV-2, INV-3

**Problem:** Встроенный Dolt хранит manifest глубже, чем проверяет Tracker, а экспорт JSONL может отсутствовать или устареть. При заполненном кеше приложение пропускает внешние записи. Пропущенный ручной sync ошибочно подтверждается как успешный.

**Approach:** Наблюдатель и резервный опрос должны обнаруживать изменения правильного проекта, в том числе через redirect, при заполненном кеше и устаревшем JSONL. Неопределённый путь — ошибка. Сохранить объединение событий, минимальный интервал и поддержку старых JSONL и Dolt без новых неподдерживаемых флагов. Отличать пропуск sync от подтверждённого успеха и отказа, не запускать сетевой обмен при чтении. Только изолированные данные и обе версии bd, без миграций и замены CLI.

</frozen-after-approval>

## Implementation Notes

Oneshot: одна цель, два связанных шага в существующем адаптере чтения и индикации синхронизации.

- `src-tauri/src/lib.rs`: на обеих версиях `list` и `ready` меняют время manifest, но не его содержимое. Поэтому сравниваем путь и байты `embeddeddolt/<dolt_database>/.dolt/noms/manifest` в наблюдателе, резервном опросе и `POLL_MEMO`. Для остальных хранилищ оставлена проверка времени. Наблюдатель сохраняет объединение и минимальный интервал.
- Абсолютный и относительный redirect проверены по `bd where --json`, в Git-проектах также по `bd context --json`. Без Git `context` 1.3.4 отказывает, хотя `list` работает. Файловые проверки следуют за redirect от корня проекта без запуска CLI. Для событий и кеша остаётся путь из интерфейса. Дисковый снимок без сведений о цели не показываем для redirect.
- `bd_sync` и `sync_bd_database`: старый sync оставлен для br и bd до 0.56 без Dolt и redirect. `app/utils/bd-api.ts`, `useSyncStatus.ts`, `DebugPanel.vue`, переводы en/ru различают `synced`, `skipped` и отказ. Обновлены README, docs/tauri, комментарии в index.vue и CHANGELOG.

## Plan Change Log

## Review Triage Log

Quick: 1 high, 1 medium. Оба замечания подтверждены и исправлены, отложенных нет.

- high → patch, E02-REQ-09, INV-2. При разрыве redirect вызов `bd_check_changed` отклонялся, а `index.vue` скрывал ошибку при непустом списке. Теперь `useIssues.ts` и `index.vue` показывают предупреждение текущего проекта и при отказе проверки, и при `POLL_PATH_UNAVAILABLE` из `bd_poll_data`. Строки сохраняются, после восстановления пути чтение повторяется даже при прежнем manifest.
- medium → patch, E02-REQ-10, INV-2. Неудачный `--version` возвращал `None`, что приравнивалось к неподдерживаемой команде. `supports_legacy_sync` теперь отличает неизвестный клиент от известного отказа в поддержке. При ручном запросе `useSyncStatus` показывает ошибку версии, фоновое чтение не запускает sync.

## Verification

- `cargo check --manifest-path src-tauri/Cargo.toml` и `cargo test --manifest-path src-tauri/Cargo.toml` — коды 0, 36 прошли, 4 изолированных по умолчанию пропущены. Проверены старый JSONL, неопределённый путь и версии sync.
- `bash /Users/maksimposudevskiy/q5oo-external.oKKnn0/run.sh`: два теста отдельно на bd 1.3.4 и 1.4.0, временные HOME и базы, код 0. До правки на 1.3.4 `redirect_opens_without_migration` не обнаружил внешнюю запись (101). Теперь при устаревшем JSONL и заполненном кеше прочитан новый заголовок; `bd_ready_and_poll_match_cli_ids` без ручного удаления `POLL_MEMO` совпадает с CLI: 5 → 6 после `gate resolve` → 101.
- `pnpm test` — 548/548, включая `tests/composables/useSyncStatus.test.ts` (до правки код 1), `pnpm exec vue-tsc --noEmit`, `pnpm build`, `git diff --check` — коды 0.
- `cargo build --manifest-path src-tauri/Cargo.toml --features dev-mcp` с временным devUrl и `bash /Users/maksimposudevskiy/q5oo-external.oKKnn0/ui.sh old sync` и `new sync`: коды 0. WKWebView через Tauri MCP показал новые задачи за 2–2,5 с прямо и через redirect, без JSONL и при устаревшем экспорте. Нет повторных вызовов в простое и команды sync в протоколе. Force Sync показывает «Синхронизация пропущена». `legacy/ui.sh old` с имитацией bd 0.49.6 и JSONL — передан `sync --no-daemon`, показаны успех и отказ (0).

### После ревью

- `pnpm exec vitest run tests/composables/useIssues.test.ts tests/composables/useSyncStatus.test.ts`: два падения до исправления (1), 32/32 после (0). `pnpm test` — 549/549 (0), `pnpm exec vue-tsc --noEmit`, `pnpm build`, `git diff --check` — коды 0.
- Повторены `cargo check --manifest-path src-tauri/Cargo.toml` (0), `cargo test --manifest-path src-tauri/Cargo.toml` (36 прошли, 4 ignored, 0), `bash /Users/maksimposudevskiy/q5oo-external.oKKnn0/run.sh` (обе версии, 4/4, 0) и сборка dev-mcp (0).
- Повторены `ui.sh old sync` и `ui.sh new sync` (0) с проверкой разрыва и восстановления redirect при непустом списке. После имитации возврата окна и опроса виден `role=alert`, число строк не меняется. При восстановлении предупреждение снято. `legacy/ui.sh old` (0) проверил успех и отказ sync, с отказом `--version` (0) — сообщение о невозможности определить версию вместо пропуска.
