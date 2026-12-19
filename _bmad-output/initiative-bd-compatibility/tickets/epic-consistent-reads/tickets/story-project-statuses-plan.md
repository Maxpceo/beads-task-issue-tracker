---
title: 'Согласовать статусы проекта, фильтры и счётчики'
type: bugfix
ticket: 3
created: '2026-12-19'
status: built
baseline_revision: '4aaca655201eac5e310b751cfc9707280b0e6d0f'
route: oneshot
route_source: pinned
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-05, E02-REQ-06, INV-1, INV-2, INV-3

**Problem:** В bd 1.3.4 и 1.4.0 без дополнительных статусов нет ключа `custom_statuses`, и Tracker отвергает корректный ответ. Редактор и исключения предлагают семь фиксированных статусов, а список «В работе» и счётчик могут расходиться.

**Approach:** Принимать ответ с `built_in_statuses` и без `custom_statuses`, отличать ошибку от пустого списка дополнительных статусов. При смене проекта использовать его справочники `bd statuses` и `bd types`. В редакторе и фильтрах предлагать `review` и `acceptance` из справочника, сохранять их имена без изменения. Согласовать группу показателя с выборкой по категории при одинаковых исключениях, в том числе если справочник получен позже задач. Сохранить существующую группу ревью: `wip` сам по себе не означает ревью или приёмку. Не менять Ready, JSONL, Dolt и флаги CLI.

</frozen-after-approval>

## Implementation Notes

Oneshot по поручению: два шага в существующем пути чтения и отображения статусов. Только временные проекты и отдельный HOME для каждой версии.

- `src-tauri/src/lib.rs`: `#[serde(default)]` только у `custom_statuses`. До исправления регрессионный тест получил `missing field custom_statuses` (101), после — прошёл (0). Отсутствие `built_in_statuses` или `null` вместо списка остаётся ошибкой.
- `useStatuses.ts` перечитывает справочник при смене проекта и CLI, игнорирует запоздалый результат и не выдаёт неизвестную категорию за `active`. `IssueListPanel` и `IssueForm` предупреждают об ошибке через en/ru. Редактор и `ExclusionFilterDropdown` используют имена из общего справочника. `useExclusionFilters` больше не удаляет проектные статусы.
- `useDashboard`, `index.vue`, `useIssues` и `issue-helpers.ts`: пересчитывать показатели и боковые списки при получении справочника, использовать существующие категории `workflow-statuses.ts`. По согласованию постоянные исключения из `useExclusionFilters` общие для статистики и списка. Поиск, обычные фильтры, системные записи и отдельный запрос Ready не менялись. Обновлены README и CHANGELOG.

## Plan Change Log

## Review Triage Log

Quick: 2 medium, оба исправлены, отложенных замечаний нет.

- medium → patch, E02-REQ-06. `index.vue` при раннем выборе In Progress передавал `in_progress` и `hooked`, а `useFilters.ts` не обновлял эту группу после загрузки статусов. Теперь при точном совпадении с прежней группой выбор следует за справочником, включая `review` и `acceptance`.
- medium → patch, E02-REQ-06. При закрытии `useIssues.ts` заменяет массив, а `useIssueDialogs.ts` обновлял другой экземпляр дашборда. `useDashboard` теперь читает общий реактивный список, переданный страницей и диалогами, вместо сохранённого массива. Боковые списки и счётчики обновляются без ожидания следующего опроса.

## Verification

- `cargo check --manifest-path src-tauri/Cargo.toml` и `cargo test --manifest-path src-tauri/Cargo.toml` — коды 0, 45 прошли, 3 изолированных теста других историй пропущены по умолчанию.
- `pnpm exec vitest run tests/composables/useFilters.test.ts tests/composables/useDashboard.test.ts` — до исправлений оба новых теста воспроизвели замечания (код 1), после 17/17 (код 0).
- После ревью `pnpm test` — 543/543, `pnpm exec vue-tsc --noEmit`, `pnpm build`, `git diff --check` — коды 0. Vitest проверяет поздний ответ, смену проекта, счётчики и исключения, исходные имена при правке.
- bd 1.3.4 и 1.4.0, по два временных проекта Embedded Dolt: `bd statuses --json`, `bd types --json` — 7 встроенных статусов без `custom_statuses`, в другом проекте ещё `review:wip`, `acceptance:wip` и тип `proposal`. После `bd update --status` и отдельной правки заголовка `bd show --json` и `bd list --all --limit=0 --json` сохранили имена. Коды 0.
- `cargo build --manifest-path src-tauri/Cargo.toml --features dev-mcp`, Tauri MCP на временной странице `pnpm build` с подключёнными слушателями MCP. Для каждой версии переключение custom → plain → custom: варианты статусов и типов в форме совпали с CLI, без предупреждений. In Progress 2 → 0 → 2, In Review 0; после нажатия In Progress оба ID в списке. Сохранены оба имени в редакторе и проверены в `bd show` (`lab-6sr` и `lab-aqh`), коды 0.
- После исправлений повторно запущен `node /Users/maksimposudevskiy/q5oo-status.59vSKL/check.mjs` через Tauri MCP: обе версии прошли переключение проектов, сверку справочников и сохранение, коды 0.
