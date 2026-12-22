---
title: 'Ожидания Gate без скрытого закрытия'
type: feature
ticket: 2
created: '2026-12-21'
status: built
baseline_revision: '0ec088ebde1291377593a662ac4764a48f8d9916'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/02-gates.png","_bmad-output/epic-bd-features/mockups/02-controls.png","docs/tauri.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-09 REQ-10 REQ-11 REQ-12 REQ-13 REQ-14 REQ-15 REQ-16 REQ-17 REQ-18 INV-1 INV-2 INV-3 INV-4 INV-5

**Problem:** ID блокировки не объясняет ожидание. Проверка может закрыть Gate других задач.

**Approach:** Причина под названием, отдельный блок в карточке. Разделить чтение, проверку проекта и адресное решение.

## Boundaries & Constraints

**Always:** INV-1 изоляция; INV-2 сохранить ввод; INV-3 отличать неизвестное; INV-4 сравнить P2 с согласованными предварительными P0/P1; INV-5 сразу сообщать об отклонениях.

**Never:** Фоновые check/GitHub, --force, правка/удаление Gate, запросы на строку, общая оптимизация, истории 3–5 (история, сроки, metadata).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| REQ-09 REQ-10 INV-3 | Смешанные связи | human + timer + блокер | Сводка, ID, тип, статус, причина, цель/срок; блокер отдельно | Не угадывать по названию |
| REQ-11 INV-2 | Создание | human: причина, timer: длительность >0, gh:run/gh:pr/bead: await-id | Проверить связь и цель | Ошибка рядом, ввод остаётся |
| REQ-12 REQ-13 | Истёкший таймер | Открытие, обновление, предпросмотр, отмена | Без записи; dry-run только по запросу | Не считать resolved закрытием |
| REQ-14 REQ-18 | Две задачи | Условия изменились | Показать охват проекта, повторить проверку после подтверждения | Отказ GitHub отдельно от подтверждённых изменений |
| REQ-15 | Два human | Подтверждение одного | Только выбранный открытый ID | Группа не подтверждает human |
| REQ-16 REQ-17 | Обход автоматики | Предупреждение, причина, подтверждение | Причина в bd, не успех условия | Пробелы или отмена — без записи |
| INV-1 INV-4 INV-5 | P2 | Изолированный Tauri | Сравнить общий путь, отдельно новые действия | Сразу сообщить о несопоставимости |

</frozen-after-approval>

## Code Map

- `src-tauri/src/lib.rs`: BdRawDependency, BdRawIssue → transform_issue; bd_show и bd_poll_data (--include-gates). Не менять KPI и интервалы. execute_bd допускает fallback cwd: требовать явный проект.
- `app/composables/useIssues.ts`: fetchPollData переносит связи; fetchIssue защищает путь, ID и поколение. `app/pages/index.vue`: две панели и обновление по mtime.

## Tasks & Acceptance

**Execution:**
- [x] `src-tauri/src/lib.rs`, `app/types/issue.ts`: на целевых bd проверить пакетные связи, единицы timeout, show и смешанный вывод check. Передать Gate отдельно от обычных связей.
- [x] `app/composables/useIssues.ts`, `app/components/issues/IssueTable.vue`, `app/components/details/IssuePreview.vue`: сводка во всех вариантах строк и детали, включая обновление кеша.
- [x] `src-tauri/src/lib.rs`, `app/utils/bd-api.ts`: зарегистрировать типизированные create/check/resolve, проверить контекст, цель, тип и подтверждения; разделить dry-run и запись.
- [x] `app/composables/useGates.ts`, `app/components/details/IssueGates.vue`, `app/pages/index.vue`: формы, охват и результаты, повторное чтение. `i18n/locales/{ru,en}.json`, `CHANGELOG.md`, `README.md`: тексты и документация.
- [x] `tests/composables/{useIssues,useGates}.test.ts`, `src-tauri/src/lib.rs`: покрыть матрицу, поздние ответы, ошибки и частичные результаты.

**Acceptance Criteria:**
- При смене проекта Tracker отклоняет операции прежнего контекста.
- После любой попытки записи Tracker сверяет фактические состояния и Ready без устаревшего кеша.
- При неполном результате Tracker показывает неопределённость без автоматического повтора записи.

## Implementation Notes

- Максим принял показатели P2 с ограничениями, без доп. оптимизации. Матрица: Rust, useGates/useIssues и сценарии Tauri MCP qa2, partial2, supp, P2. Повтор полных проверок — код 0.

- Реализация и тесты добавлены. Отчёт исполнителя: 587 Vitest, 54 Rust (4 ignored), vue-tsc, cargo check, git diff --check — 0. Tauri MCP на 1.3.4 и 1.4.0, gh изолирован. Подробности и ограничения в x8p9, /private/tmp/gates.2raX.
- До приёмки: P1 → P2 открытие 1668/341 → 1897/384 мс, RSS 812 → 824 МиБ, простой 0 вызовов bd. P1 одна пара, P2 три до последних правок. Сообщено Максиму, требуется решение по сравнению. Продолжить со сверки diff и матрицы шага 3, затем независимое ревью.

## Plan Change Log

## Review Triage Log

Итог: исправлены пункты 1–10, пункт 11 отклонён как отдельная согласованная правка. Отложенных исправлений нет. После исправлений pnpm test (598), vue-tsc, cargo check, cargo test (55, 4 ignored), git diff --check — 0. Повтор Tauri MCP на обеих версиях: /private/tmp/gatesreview.DoDSoC/{qa,partial,supp}.final.log — 0. Первый запуск драйвера до готовности WKWebView завершился ошибкой MCP, повтор с увеличенным ожиданием успешен. P2 принят с ранее указанными ограничениями.

Quick: high 3, medium 6, low 1, false 1. Локальные исправления в рамках существующих действий, без новых публичных команд.
1. high / patch — verify_project_context проверяет текущий redirect, но не сравнивает с предпросмотром. Сверить путь и сеанс перед применением.
2. medium / patch — при dependencyCount > 0 без связей poll сохраняет gates, теряет blockedBy. Сохранить оба.
3. high / patch — fetchIssue подставляет список без признака неполноты. Не подтверждать запись по старым данным.
4. medium / patch — текст говорит о наблюдении, но фильтр closedIssues включает tombstone и сравнение количества не доказывает авторство закрытия. Разделить факты.
5. medium / patch — editing отключает рекомендованное обновление, cancel очищает поля.
6. high / patch — пустой show снимает выделение и сбрасывает форму при наличии задачи в списке.
7. medium / patch — close_reason проверяется, но не передаётся в детали.
8. low / patch — неизвестный статус включён в знаменатель без оговорки.
9. medium / patch — readonly не скрывает изменение relations для Gate.
10. medium / patch — Gate обходит localWriteNotifier; вытесненный poll возвращает null и перезаписывает Ready ошибкой.
11. false — изменение AGENTS.md отдельно поручено Максимом до реализации, не откатывать и не включать в коммит функциональности.

## Design Notes

Общие формы и состояние для обеих панелей. Разбирать текст перед JSON отдельно от сводки; не обещать точный список закрытий заранее.

## Verification

- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, `git diff --check`: код 0.
- Tauri MCP: все сценарии story-gates и общие проверки test-plan на установленной и последней стабильной bd, изолированный gh. Сверить ID с CLI.
- P2: dev-mcp, 1400×900, 1.3.4/60, 90 с простоя, /private/tmp/owners.tZhg/repeat.py и report.py. Разделить холодные и прогретые повторы. Замерить открытие с Gate/без, предпросмотр, возврат к фону, кадры, CPU, RSS, вызовы bd. В x8p9 записать команды, коды, разброс и ограничения, в y11w — сводку. Не выдавать неполную базу за полную.
