---
title: 'Недостоверность сохранённых Gate'
type: bugfix
ticket: 8
created: '2026-12-25'
status: built
baseline_revision: 'a24da826ba57585c765ac66b4171934603af48dd'
route: oneshot
route_source: pinned
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/02-gates.png"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-09 REQ-10 INV-1 INV-2 INV-3 INV-4 INV-5

**Problem:** Неполное чтение сохраняет прошлые ожидания, но таблица и записи карточки выглядят актуальными.

**Approach:** Довести gatesStale до всех сводок, включая ребёнка свёрнутого эпика, и одинаково предупредить в строке и каждой записи. При полном ответе показать актуальные данные без предупреждения, включая подтверждённое отсутствие ожиданий.

</intent-contract>

## Implementation Notes

Задан oneshot: локальная ошибка представления, признак уже поступает из useIssues. Не менять чтение, действия или ввод. Только короткие проверки на изолированных данных без P0–P5.

В useIssues и issue-helpers расширено превью активного ребёнка. IssueTable передаёт объект в GateSummary; сводка, её подсказка и статьи IssueGates используют gates.unverified (en/ru). Обновлён CHANGELOG. В tests/components/GateSummary.test.ts три варианта таблицы и карточка проверяются вместе. До правки таблица показывала только `bead other-1`.

## Plan Change Log

## Review Triage Log

### 2026-12-25 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: нет. Вложенное ревью недоступно; по поручению самостоятельно проверены все пять мест GateSummary, путь gatesStale от retainSparseLinks до превью и карточки, снятие предупреждения и обе локали.

## Verification

- Vitest: на таблице, свёрнутом эпике и карточке воспроизвести дефект и проверить переходы полный → неполный → полный, включая пустой массив.
- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `git diff --check` — без ошибок.

## Auto Run Result

Status: built

Непроверенные ожидания отмечены одним предупреждением в таблице и карточке. Полный ответ снимает его; пустой список убирает ожидания и возвращает точный счётчик.

- `app/composables/useIssues.ts`, `app/utils/issue-helpers.ts` — тип и формирование превью с gatesStale.
- `app/components/issues/IssueTable.vue`, `app/components/issues/GateSummary.vue` — передача и маркировка сводок.
- `app/components/details/IssueGates.vue` — предупреждение для каждой сохранённой записи.
- `i18n/locales/en.json`, `i18n/locales/ru.json` — общий ключ предупреждения.
- `tests/components/GateSummary.test.ts` — обновление и очистка ожиданий в трёх режимах таблицы и карточке.
- `CHANGELOG.md` — описание исправления; `bug-stale-gates-plan.md` — план и результат.

Самопроверка: исправлений по ревью 0 (high 0, medium 0, low 0), отложено 0, отклонено 0. Повторное ревью: false.

`pnpm exec vitest run tests/components/GateSummary.test.ts`: до исправления код 1 (нет предупреждения), после 3/3, код 0. `pnpm test`: 656/656, 50 файлов, код 0. `pnpm exec vue-tsc --noEmit`: сначала код 2, после уточнения фикстуры и подключения ru код 0. `git diff --check`, `git diff --cached --check`: код 0. Проверка в jsdom на изолированных данных, без независимого вложенного ревью, экранного прогона и P0–P5.
