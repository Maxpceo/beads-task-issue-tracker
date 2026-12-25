---
title: 'Превью свёрнутого эпика при выборе исполнителя'
type: bugfix
ticket: 6
created: '2026-12-25'
status: built
baseline_revision: 'aa8859448ff6f1a2e68fd21682f3177bf4224dc8'
route: oneshot
route_source: pinned
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/01-owners.png"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-06 INV-1 INV-2 INV-3 INV-4 INV-5

**Problem:** В свёрнутом эпике Alice после выбора Alice видны название и данные активной задачи Bob.

**Approach:** Ограничить выбор активного ребёнка отфильтрованными задачами. При отсутствии совпадения скрыть превью, при наличии показать задачу Alice. Сохранить число всех детей и закрытых задач до и после сброса.

</intent-contract>

## Implementation Notes

Маршрут oneshot задан явно: локальная ошибка группировки, без изменения CLI и данных. Только короткие проверки на изолированной выборке, без повторения P0–P5.

В `tests/composables/useIssues.test.ts` исходный сценарий вернул p-1.1 со сроком Bob вместо отсутствующего превью. В `app/composables/useIssues.ts` переданы ID совпадений до пагинации при действующем фильтре исполнителя. В `app/utils/issue-helpers.ts` ограничен только поиск активной задачи, а не расчёт прогресса. Глобальный поиск и отдельный список просрочки по-прежнему обходят фильтр. Обновлён `CHANGELOG.md`.

## Plan Change Log

## Review Triage Log

### 2026-12-25 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: нет. Вложенное ревью недоступно; по поручению выполнена самостоятельная проверка diff, пути от фильтра до обеих таблиц и вывода названия, срока и Gate из `inProgressChild`.

## Verification

- `pnpm exec vitest run tests/composables/useIssues.test.ts` — воспроизвести расхождение ID до исправления, проверить исправление и общий прогресс после.
- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `git diff --check` — без ошибок.

## Auto Run Result

Status: built

Превью ограничено совпадениями по исполнителю, общий прогресс не изменён.

- `app/composables/useIssues.ts` — отбор ID до пагинации.
- `app/utils/issue-helpers.ts` — выбор первого подходящего активного ребёнка.
- `tests/composables/useIssues.test.ts` — Bob, Alice, граница страницы, сброс и прогресс.
- `CHANGELOG.md` — описание исправления.
- `_bmad-output/epic-bd-features/tickets/bug-owner-preview-plan.md` — план и результат.

Самопроверка: исправлений по ревью 0 (high 0, medium 0, low 0), отложено 0, отклонено 0. Повторное ревью: false.

`pnpm exec vitest run tests/composables/useIssues.test.ts`: до исправления код 1 (видна p-1.1), после 64/64, код 0. `pnpm test`: 650/650, 49 файлов, код 0. `pnpm exec vue-tsc --noEmit`, `git diff --check`, `git diff --cached --check`: код 0 каждый. Ограничения: без независимого вложенного ревью, экранного прогона и длинных замеров.
