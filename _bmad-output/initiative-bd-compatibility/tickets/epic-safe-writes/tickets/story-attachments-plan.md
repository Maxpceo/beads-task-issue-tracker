---
title: 'Защитить чужие вложения при удалении карточки'
type: bugfix
ticket: 5
created: '2026-12-19'
status: built
baseline_revision: '5bb8d60d310dab3ed6f2978b1af087bd37279003'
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

**Traces:** E01-REQ-09, E01-REQ-10, INV-1, INV-2, INV-3

**Problem:** После адресного удаления фоновая команда считает отсутствующие в list каталоги бесхозными. В списке может не быть gate или строки, которую не удалось разобрать.

**Approach:** Удалить фоновый обход вместе с его IPC и оставить только адресную очистку после подтверждения bd delete. При отказе сохранить все файлы. Не менять флаги, поддержку JSONL и Dolt.

</intent-contract>

## Implementation Notes

Oneshot: механическое удаление одной цепочки вызовов, менее 100 новых или изменённых строк логики и тестов.

- Убраны вызов в `app/composables/useIssues.ts`, обёртка `app/utils/bd-api.ts` и команда из `src-tauri/src/lib.rs`. Адресный `bd_delete` не менялся. Обновлены `docs/attachments.md` и `CHANGELOG.md`.
- `tests/composables/useIssues.test.ts` проверяет отказ и повторное удаление без фонового IPC. В Rust реальный gate скрыт, строка испорчена только в копии ответа; после возврата команды нет фоновой работы.

## Plan Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 1 findings — high 0, medium 0, low 0, false 1, maybe-false 0
- findings:
  - `false` `reject` Пропуск строки моделируется отдельно от удаления. Передавать результат парсера в очистку некуда: `deleteIssue` вызывает только `bdDelete`, а `bd_delete` строит единственный путь из ID цели. Нет ни запроса списка, ни фонового IPC. Тест отдельно подтверждает пропуск ID и сравнивает байты на диске в том числе для владельца, которого вообще нет в базе.

## Verification

- `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, `pnpm test`, `pnpm exec vue-tsc --noEmit` — без ошибок.
- Изолированные HOME и проекты bd 1.3.4 и 1.4.0: сравнить list с gate и без него. После удаления проверить отсутствие целевого каталога и байты обычного, скрытого и пропущенного вложений; при отказе сравнить все файлы. Убедиться, что отложенного удаления нет.
- В отдельном процессе с временным HOME и абсолютным `BD_TEST_BINARY`: `cargo test --manifest-path src-tauri/Cargo.toml --lib delete_preserves_other_attachments -- --ignored`.

## Auto Run Result

Status: built

- `app/composables/useIssues.ts` — удалён фоновый вызов; `app/utils/bd-api.ts` — удалена обёртка IPC.
- `src-tauri/src/lib.rs` — удалены массовая очистка и регистрация, добавлен изолированный тест удаления.
- `tests/composables/useIssues.test.ts` — отказ и успех без фоновой команды.
- `docs/attachments.md` — адресное удаление; `CHANGELOG.md` — исправление; этот план — ход проверки.
- Quick: исправлено high 0, medium 0, low 0; отложено 0, отклонено 1 (список больше не участвует в удалении). Повторное ревью не рекомендовано.
- Все команды выше завершились с кодом 0: Vitest 525, Cargo 41 плюс отдельный тест на каждой версии bd, vue-tsc и cargo check.
- Неподтверждённые каталоги остаются на диске. Проверку WKWebView через Tauri MCP выполняет владелец отдельно.
