---
title: 'Сроки, откладывание и просроченные задачи (61zg)'
type: feature
ticket: 4
created: '2026-12-23'
status: built
baseline_revision: '4811ed6598e7a51588f2023e0fb3ccc11bc88a0a'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/04-dates.png"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-26, REQ-27, REQ-28, REQ-29, REQ-30, REQ-31, REQ-32, REQ-33, REQ-34, REQ-35; INV-1, INV-2, INV-3, INV-4, INV-5

**Problem:** Статус deferred не объясняет, когда вернётся задача. Нет общей выборки просроченных.
**Approach:** Изменять две даты независимо через bd. Отображать локальные моменты и считать просрочку по общим данным проекта.

## Boundaries & Constraints

**Always:** INV-1 изолированные базы; INV-2 сохранять ввод и данные; INV-3 отличать неизвестное от пустого; INV-4 сравнить P4 с P3 и P0 в Tauri; INV-5 сразу сообщить Максиму о регрессии или несопоставимости и согласовать действия до приёмки.
**Never:** Не восстанавливать захват автоматически, не менять интервалы опроса, системный CLI или рабочие базы. Без общей оптимизации и фильтра metadata (5, w1ro).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| REQ-26 | Срок | Быстрый выбор, явное время, изменение, снятие | При записи сохраняются статус и возврат | При отказе оставить ввод |
| REQ-27 | Карточка и строка | Смещение, полночь | При просмотре видны местные даты или бессрочность | Не выдавать ошибку за отсутствие |
| REQ-28 | Отложить, перенести | Будущее или без даты | При снятии даты остаётся deferred | Отклонить прошлое |
| REQ-29 | Конфликт | Возврат ≥ срока | До записи предупредить | При отмене не писать |
| REQ-30 | in_progress | Есть захват | До подтверждения предупредить о потере и возврате в open | Отмена сохраняет захват |
| REQ-31 | Вернуть раньше | С блокером и без | После команды сверить статус, assignee и Ready с bd | Не объявлять неподтверждённый успех |
| REQ-32 | Счётчик | До фильтров | Считать прошедшие due_at включая deferred, кроме closed | Отметить неполноту |
| REQ-33 | Клик | Есть отбор | Заменить выборку точными ID счётчика | Не добавлять родителей |
| REQ-34 | Внешняя запись | Установка, перенос в прошлое, снятие | После синхронизации обновить список, просмотр и число | Не затереть черновик |
| REQ-35 | Без записи | Пересечение срока | Обновить индикаторы общими часами | Без вызовов и таймеров на строку |

</frozen-after-approval>

## Code Map

- `src-tauri/src/lib.rs`: DTO списка и show, execute_bd, poll. `app/composables/useIssues.ts`: обе сигнатуры, refreshSelectedIssue, группировка.
- `app/pages/index.vue`: provideOwnerDisplay, watcher, два макета. `app/composables/useDashboard.ts`: свежий fetchPollData после записи.

## Tasks & Acceptance

**Execution:**
- [x] `src-tauri/src/lib.rs`, `app/types/issue.ts`, `app/utils/bd-api.ts`: проверить CLI, провести даты и типизированные операции update --due, defer, снятие даты с deferred, undefer.
- [x] `app/composables/useIssues.ts`, `useDashboard.ts` рядом: согласовать список, выбор и Ready после записи и при автоматическом возврате; защитить от старых ответов.
- [x] `app/utils/issue-dates.ts`, `app/composables/useOwnerDisplay.ts`: локальное время с явным смещением, ближайший переход, пробуждение, единое множество ID.
- [x] `app/components/details/IssueDates.vue`, `app/components/issues/IssueTable.vue`, `app/components/dashboard/DashboardContent.vue`, `app/pages/index.vue`: действия, подтверждения и выборка по макету в обоих режимах. Обновить `i18n/locales/{ru,en}.json`, `CHANGELOG.md`, `README.md`.
- [x] `tests/utils/issue-dates.test.ts`, `tests/composables/useIssues.test.ts`, `src-tauri/src/lib.rs`: покрыть матрицу, старый кеш, ошибки и смену проекта.

**Acceptance Criteria:**
- INV-2: При неполном ответе Tracker не повторяет запись автоматически.
- INV-4: После серии P4 отчёт показывает отклик, паузы, CPU, RSS пик/остаток и вызовы bd относительно обеих баз.
- INV-5: При отклонениях приёмка ждёт решения Максима.

## Implementation Notes

Сроки и возврат проведены через Rust, IPC, общие часы и обе панели. После сравнения с P3 восстановлен обычный порядок list → подтверждение исходной ревизии → ready. При истёкшем возврате список сверяется повторно, при принудительном обновлении ready идёт первым. Интервалы и фильтрация событий не менялись.

P4: результаты и ограничения в 61zg и y11w. Детали `/private/tmp/pair.mJ6sOj/{reportF.txt,matched.txt,qaFretry.log}` (временные файлы). 623 теста Vue/TS, 59 Rust, 4 игнорируются. До приёмки — решение Максима по остаточным различиям, завершение проверок и ревью.

Максим принял P4 с ограничениями (включая +4 мс в дополнительной серии). После Quick: pnpm test 633/633, vue-tsc, cargo check, cargo test 59/59 (4 ignored), git diff --check, cargo build dev-mcp — код 0. Повтор Tauri MCP на 1.3.4 и 1.4.2 — 0/0 (после таймаута MCP при первом старте 1.3.4, код 1). Функциональные результаты, не новая база производительности: окно теряло фокус.

Все четыре пропущенных по умолчанию теста Rust запущены отдельно с изолированными HOME/TMPDIR на bd 1.3.4 и 1.4.2: 8/8, включая вложения, комментарии, зависимости и Ready. Физическая клавиатура и системный reduced motion проверялись только через автоматические тесты поведения, не вручную. Замечаний ревью в отложенной работе нет.

## Plan Change Log

## Review Triage Log

Quick: high 2, medium 5, low 0, false 1, maybe-false 0.

| Проверка | Вердикт | Основание и решение |
|---|---|---|
| REQ-30 | high · patch | IssueForm отправляла смену in_progress → deferred без предупреждения. Запрошено подтверждение до сохранения, отмена сохраняет форму. |
| REQ-27/34 | high · patch | Пропущенная дата show попадает в IPC как null. useIssues сохраняет известное значение списка до подтверждённого снятия. |
| REQ-26/28 | medium · patch | Преобразование в локальную минуту теряло секунды и смещение. Нет записи без изменения, быстрый выбор хранит момент. |
| INV-2 | medium · patch | Прошедшее время при подтверждении оставляло pending. Сброшен только pending, ввод доступен. |
| REQ-31 | medium · patch | Поздний список мог вытеснить проверку Ready. При отсутствии нового снимка показывается ошибка Ready. |
| REQ-28/31 | medium · patch | Планировщик отбрасывал запрос во время опроса. Одна проверка после завершения с отменой при смене проекта. |
| REQ-33 | medium · patch | Прогресс эпика считался только по просроченным. Восстановлены полные счётчики без лишних строк и предпросмотра. |
| INV-4/5 | false · reject | Ограничения P0 и больших наборов раскрыты до приёмки, решение Максима записано в 61zg и y11w. |

## Design Notes

Переиспользовать часы захватов и один компонент действий. Таймер не доказывает возврат: сверить список после Ready, если он прочитан раньше.

## Verification

- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`: код 0.
- Пройти [план](../test-plan.md) и матрицу в Tauri MCP на установленном и последнем стабильном bd. Сверить ID с `bd list --overdue`, `bd ready`. Повторить общий маршрут P0/P3, отдельно переход по счётчику, внешнюю правку, дедлайн и возврат без ручной перезагрузки. Сохранить сырые данные, медианы, разброс и ограничения в 61zg, сводку в y11w.
