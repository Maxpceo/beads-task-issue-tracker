---
title: 'Отказ обновления схемы Dolt и безопасный перенос'
type: bugfix
ticket: 4
created: '2026-12-19'
status: built
baseline_revision: '1d5114ee51aad4bc40e2e2ab37e806daba6d38d2'
route: oneshot
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E01-REQ-07, E01-REQ-08, INV-1, INV-2, INV-3

**Problem:** Ошибка чтения Dolt теряет migrate_consent. Перенос старого хранилища может удалить каталог до запуска неподдерживаемой команды, затем выполнить init/import.

**Approach:** Передать версии схемы из отказа через существующий строковый IPC. Вместо пустого списка, ремонта и переноса показать предупреждение на русском и английском: обновление необратимо, нужна внешняя копия и решение владельца. Не задавать согласие. Разрешить перенос только для известного старого проекта при подтверждённых флагах CLI. При неопределённости или отказе остановиться без удаления, переименования и повторной инициализации.

</intent-contract>

## Implementation Notes

Oneshot: основная правка — удаление обходного пути в src-tauri/src/lib.rs, оценка до 100 строк новой логики с повторным использованием обработки ошибок useIssues и разметки app/pages/index.vue.

В src-tauri/src/lib.rs разобраны оба потока CLI, добавлены проверки пути, маркеров и migrate --help, удалены очистка и init/import. Исправлен ключ IPC needsMigration. useMigrateToDolt останавливает загрузку при отказе проверки; useIssues и index.vue показывают отказ схемы в обоих макетах. Обновлены ru/en, README, CHANGELOG, тесты Rust и tests/composables/useIssues.test.ts.

## Plan Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 2 findings — high 2, medium 0, low 0, false 0, maybe-false 0
- findings:
  - [high] [patch] После отказа при смене проекта опрос мог запустить sync и запись JSONL. Не возобновляем опрос до успешного переноса или смены проекта.
  - [high] [patch] Проверка вложений могла менять файлы до отказа схемы. Обе точки вызова перенесены после успешного чтения.

### 2026-12-19 — Review pass (follow-up)
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: повторно проверены оба исправления в index.vue, нарушений не найдено.

## Verification

- cargo check и cargo test с --manifest-path src-tauri/Cargo.toml: отказ из обоих потоков, JSONL, embedded, обычный Dolt и неполный каталог с контрольным файлом.
- pnpm test и pnpm exec vue-tsc --noEmit: предупреждение вместо ремонта или переноса.
- Отдельный HOME и проект: bd 1.3.4 → list bd 1.4.0 (66 → 74, отказ), сверить файл и чтение старым CLI. Проверка WKWebView отдельно владельцем.

## Auto Run Result

Status: built

Отказ смены схемы отделён от переноса. Изменения файлов перечислены в Implementation Notes. План фиксирует проверки и два прохода ревью.

- Quick: исправлено 2 high; повторно 0. Отклонённых и отложенных замечаний нет. Ещё один проход не требуется.
- pnpm test: 524/524; pnpm exec vue-tsc --noEmit: без ошибок; cargo check и cargo test: 41/41. Все команды завершились с кодом 0.
- Изолированный embedded Dolt: bd 1.4.0 list завершился с ожидаемым кодом 1, версии 66 → 74; shasum -c подтвердил целостность контрольного файла, bd 1.3.4 повторно прочитал sentinel. Обе справки migrate без --to-dolt.
- Осталась проверка WKWebView через Tauri MCP владельцем. Приложение не запускалось.
