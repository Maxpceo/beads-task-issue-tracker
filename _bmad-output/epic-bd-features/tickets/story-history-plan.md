---
title: 'История изменений и повторные назначения'
type: feature
ticket: 3
created: '2026-12-23'
status: built
baseline_revision: '4cd2c0b5eb070be1141920fa088310560764f34e'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/03-history.png","docs/tauri.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-19 REQ-20 REQ-21 REQ-22 REQ-23 REQ-24 REQ-25 INV-1 INV-2 INV-3 INV-4 INV-5

**Problem:** Локальные уведомления не показывают полную историю bd. По текущему назначению нельзя увидеть возврат задачи прежнему исполнителю.

**Approach:** В карточке по запросу показывать ленту правок с авторами и отдельную последовательность назначений по версиям.

## Boundaries & Constraints

**Always:** INV-1 изолированные проверки; INV-2 сохранить ввод; INV-3 отличать неизвестное; INV-4 сравнить P3 с P2 и предварительным P0; INV-5 сразу сообщать об отклонениях.

**Never:** Запись в bd из истории, чтение диалогов Pi, фоновые запросы истории, вычисление времени работы, сроки (4), метаданные поиска (5).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| REQ-19 INV-2 | Смена вкладки | Черновик | Карточка, История, Назначения; ввод сохранён | Не переносить в чужую задачу |
| REQ-20 REQ-25 | Лента | Даты, actor | Сначала новые, автор события | Не заменять на Committer, не придумывать порядок при совпадении дат |
| REQ-21 | Было и стало | Полный old_value, частичный new_value | Только подтверждённые изменения | Пропуск ключа не удаление |
| REQ-22 | Комментарии | События и comments | Восполнить пропуски без дублей | Одинаковый текст не доказывает дубль |
| REQ-23 | Версии | B → B → A → B | 3 периода, 2 исполнителя | Снятие завершает период |
| REQ-24 | UUID | Назначение сейчас и ранее | Текущий из карточки, копирование полного ID | Не считать пустое имя исполнителем |
| REQ-25 INV-3 | Частичный ответ | Нет части версий или событий | Обозначить пробелы, отличать пустой ответ от ошибки | Без вымышленных значений и итогов |
| INV-1 INV-4 INV-5 | P3 | Изолированный Tauri | Измерить обычный и новый путь | Сообщить о регрессии или несопоставимости |

</frozen-after-approval>

## Code Map

- `src-tauri/src/lib.rs`: execute_bd добавляет --json, регистрация рядом с bd_comments_add. Явный cwd и ID. `app/utils/bd-api.ts`: образец bdShow.
- `app/pages/index.vue`: две панели под IssueDetailHeader. Сохранить IssueForm, IssuePreview, Gate и локальный newComment в CommentSection. `app/composables/useGates.ts`: синхронные поколения проекта и выбора.

## Tasks & Acceptance

**Execution:**
- [x] `src-tauri/src/lib.rs`, `app/utils/bd-api.ts`, `app/types/issue.ts`: типизированное чтение history ID --events, comments ID и history ID. Различать сбои источников.
- [x] `app/utils/issue-history.ts`: нормализовать события и комментарии, сравнить поля; объединить соседние назначения по последовательности версий, считать уникальные полные ID.
- [x] `app/composables/useIssueHistory.ts`: загрузка по вкладке, защита от устаревших ответов, повторное открытие.
- [x] `app/pages/index.vue`, `app/components/details/IssueHistory.vue`: общие вкладки в обеих панелях, раскрытие правок и периоды по макету. Переиспользовать `app/components/ui/copyable-id/CopyableId.vue`. `i18n/locales/{ru,en}.json`, `CHANGELOG.md`, `README.md`: тексты и документация.
- [x] `tests/utils/issue-history.test.ts`, `tests/composables/useIssueHistory.test.ts`, `src-tauri/src/lib.rs`: матрица, неполные данные, переключение A → B → A.

**Acceptance Criteria:**
- Когда пользователь открывает обычную карточку, Tracker не запрашивает историю.
- При смене задачи или проекта Tracker не показывает ответ прежнего выбора.
- Если между назначениями изменились только заметки, метки или приоритет, Tracker не добавляет период.

## Implementation Notes

- Вкладки и чтение по запросу реализованы. Проверки матрицы: Rust, Vitest и /private/tmp/hist.sasX/finalqa.py на 1.3.4 и 1.4.2 (Tauri MCP, код 0). P3 принят Максимом с ограничениями, включая только два полных замера простоя; детали в 6xfp и y11w. Повторные 610 Vitest, vue-tsc, cargo check, cargo test (56, 4 ignored), git diff --check — 0.

## Plan Change Log

## Review Triage Log

Итог: все 5 замечаний обработаны, переносов нет. 614 Vitest, vue-tsc, cargo check, cargo test (56, 4 ignored), git diff --check — 0. Tauri MCP на 1.3.4 и 1.4.2: /private/tmp/histreview.mDEQ1f/final.log, 0 после увеличения ожидания открытия и сокращения диагностики MCP. Tab, Shift+Tab, Enter, Space проверены на компоненте в headless Chrome с подменой IPC и буфера обмена, не физической клавиатурой в WKWebView.

Quick: 0 high, 5 medium, 0 low, 0 false; локальные исправления в пределах REQ-19–25.
1. medium / patch — finalqa.py:17–18 возвращает [] вопреки известному комментарию; useIssueHistory не сверяет количество, UI сообщает об отсутствии.
2. medium / patch — historyFeed подставляет JSON с одним comment_id как текст, если comments не восполнил сообщение.
3. medium / patch — строковое повреждённое обновление при полном old_value не даёт сравнения и не отмечено неполным.
4. medium / patch — text-primary и text-muted-foreground на тёмном фоне #252526 дают 2,4:1 и 3,9:1 соответственно.
5. medium / patch проверки — программные focus/click в finalqa.py не проверяют клавиатурное управление. Нужна проверка активации клавишами; не менять системные настройки.

## Design Notes

На изолированных 1.3.4 и 1.4.0 события содержат строковые значения, версии — CommitDate и Issue. Не всякая строка — JSON. В проверенной задаче комментарий отсутствовал в событиях. Не дублировать обработку в двух макетах.

## Verification

- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, `git diff --check`: код 0.
- Tauri MCP на установленной и последней стабильной bd: все проверки story-history и общие проверки test-plan, включая смену автора приоритета, UUID, ошибки и регрессию Gate.
- P3: повторить общий маршрут P2 и P0 (dev-mcp 1400×900, 1.3.4/60, 90 с простоя; /private/tmp/owners.tZhg/repeat.py и report.py). Отдельно открыть длинную историю, сменить задачу до ответа и вернуться. Записать холодные и прогретые задержки, кадры, CPU, RSS, вызовы bd, разброс, коды и ограничения в 6xfp, сводку в y11w. Не считать неполную базу доказательством отсутствия регрессий.
