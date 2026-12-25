---
title: 'Актуальность Ready после изменения Gate'
type: bugfix
ticket: 7
created: '2026-12-25'
status: built
baseline_revision: '5a65f5e0e88b16f263b2a93fc1c464ebe9099915'
route: oneshot
route_source: pinned
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/02-controls.png"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-18 INV-1 INV-2 INV-3 INV-4 INV-5

**Problem:** После записи Gate более новый список может вытеснить проверку, не обновив Ready. Дашборд продолжит показывать старую готовность.

**Approach:** По образцу сроков сравнить снимки Ready до и после опроса. При вытеснении без новой публикации показать недоступность, не ноль; сохранить более новую публикацию. При успешной проверке показать подтверждённую выборку.

</intent-contract>

## Implementation Notes

Задан oneshot: локальная гонка в useGates, контракт дашборда уже различает отсутствие данных и пустой ответ. Только короткие проверки с изолированными данными без P0–P5.

В `app/composables/useGates.ts` проверка идентичности readySnapshot ограничена записями: вытесненное чтение без записи по-прежнему не сбрасывает Ready. В `tests/composables/useGates.test.ts` подключён useDashboard, до исправления получен 1 вместо null. Обновлён `CHANGELOG.md`.

## Plan Change Log

## Review Triage Log

### 2026-12-25 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: нет. Вложенное ревью недоступно; по поручению самостоятельно проверены diff, вытеснение fetchPollData, защита проекта и карточки, вывод null как прочерка и ошибки в DashboardContent и KpiCard.

## Verification

- `pnpm exec vitest run tests/composables/useGates.test.ts` — воспроизвести старый Ready, проверить оба порядка ответов и успешное обновление на дашборде.
- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `git diff --check` — без ошибок.

## Auto Run Result

Status: built

При вытеснении проверки после записи Gate старый Ready заменяется неизвестностью, новый сохраняется. Подтверждённая пустая выборка даёт ноль.

- `app/composables/useGates.ts` — проверка публикации Ready после записи.
- `tests/composables/useGates.test.ts` — готовность до и после вытеснения, успешное чтение.
- `CHANGELOG.md` — описание исправления.
- `_bmad-output/epic-bd-features/tickets/bug-gate-ready-plan.md` — план и результат.

Самопроверка: исправлений по ревью 0 (high 0, medium 0, low 0), отложено 0, отклонено 0. Повторное ревью: false.

`pnpm exec vitest run tests/composables/useGates.test.ts`: до исправления код 1 (1 вместо null), после 19/19, код 0. `pnpm test`: 653/653, 49 файлов, код 0. `pnpm exec vue-tsc --noEmit`: сначала код 2, после исправления типа тестовой задачи код 0. `git diff --check`, `git diff --cached --check`: код 0. Опрос имитирован, без независимого вложенного ревью, экранного прогона и длинных замеров.
