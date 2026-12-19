---
title: 'Загружать комментарии и обратные связи в карточке'
type: bugfix
ticket: 1
created: '2026-12-19'
status: built
baseline_revision: '09f87fbd3a2bf43fd09dd7e6ab3750863b73853e'
route: oneshot
route_source: pinned
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-01, E02-REQ-02, INV-1, INV-2, INV-3

**Problem:** В bd 1.3.4 и 1.4.0 обычный `show` возвращает число комментариев и обратных связей, но не сами записи. Карточка выглядит пустой даже после добавления комментария.

**Approach:** Запрашивать тела комментариев и обратные связи через существующий `bd_show` только для поддерживающего CLI. При открытии, после добавления комментария, обновления списка и повторного открытия показывать сами комментарии, обе стороны блокировки, родителя и потомков без дублей. Отличать неполный ответ и ошибку чтения от пустых коллекций. Не опрашивать каждую строку, сохранить старые JSONL и Dolt.

</frozen-after-approval>

## Implementation Notes

Oneshot по поручению: два шага одной истории, без нового транспорта и изменений других функций дашборда. Проверки только на временных данных с отдельным HOME.

- `src-tauri/src/lib.rs`: `bd_show` добавляет `--include-comments --include-dependents` только для bd ≥ 1.3.4. Счётчик 0 при отсутствии массива означает пустой список; неизвестный размер и недостающие записи отличимы от пустоты. Проверки legacy, br и неизвестного CLI — без новых флагов.
- `app/composables/useIssues.ts`, `app/types/issue.ts`: для выбранной задачи сохранили детали при неполном чтении. В обоих CLI запись комментария не изменила `updated_at`, поэтому сверяем и `comment_count`. Не сравниваем `dependent_count` между list и show: в примере с ребёнком и блокировкой это 1 и 2 соответственно.
- `app/pages/index.vue`, `app/components/details/CommentSection.vue`, `app/components/details/IssuePreview.vue`, `i18n/locales/{en,ru}.json`: показываем неполноту без ложного нуля; подтверждение записи зависит от результата команды. Обновлены `tests/composables/useIssues.test.ts` и `CHANGELOG.md`.

## Plan Change Log

## Review Triage Log

Quick: 3 замечания, все подтверждены и исправлены, отложенных нет.

- `medium` `patch` — `onPaletteSelect` показывал только строку списка без запроса деталей. Открытие через Cmd+K в текущем и другом проекте теперь вызывает `handleSelectIssue`, как выбор из таблицы.
- `medium` `patch` — при частично заполненных массивах `fetchIssue` сохранял прежние данные только для пустого ответа. Неполные комментарии, блокируемые задачи и дети теперь объединяются по ID; полный ответ остаётся источником истины.
- `medium` `patch` — из раздела «Блокирует» выбранный ID передаётся как `blockerId`. После удаления `removeDependency` перечитывает выбранную сторону связи, а не только `issueId`.

## Verification

- После ревью `pnpm test` — 535/535, `pnpm exec vue-tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml` — 43 прошли, 3 изолированных пропущены по умолчанию, `git diff --check` — все коды 0.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib bd_show_loads_comments_and_both_sides_of_blocks -- --ignored` с отдельными временными HOME, Embedded Dolt и `BD_TEST_BINARY` для bd 1.3.4 и 1.4.0 — код 0 на каждой версии. Обычный show неполный, через команды Tauri после записи и опроса — 1/1 тело `Probe`, по одной связи в обе стороны, один родитель и один ребёнок. Проверяли команды Tauri напрямую, не WKWebView.
- `pnpm exec vitest run tests/composables/useIssues.test.ts` — 27/27, код 0: обновление списка, открытие после комментария, отказ и неполное чтение, смена выбранной задачи, объединение по ID и удаление обратной блокировки.
- `node --input-type=module` — код 0: изолированное выполнение обработчиков `onPaletteSelect` и `handleSelectIssue` из `index.vue` с подменёнными зависимостями подтвердило `selectIssue` → `fetchIssue` для обоих вариантов Cmd+K.
