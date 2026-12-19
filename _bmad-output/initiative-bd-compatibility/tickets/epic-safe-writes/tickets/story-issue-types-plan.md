---
title: 'Исходные типы задач и справочник проекта'
type: bugfix
ticket: 3
created: '2026-12-19'
status: built
baseline_revision: e9c277d435760c409d19d65d9883a501a1605206
route: full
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

**Traces:** E01-REQ-05, E01-REQ-06, INV-1, INV-2, INV-3

**Problem:** Rust и бейдж заменяют незнакомые типы на task. Форма и фильтры ограничены восемью значениями.

**Approach:** Передавать строку bd без изменений. Использовать один справочник bd types --json по пути проекта и показывать фактический тип даже вне справочника.

## Boundaries & Constraints

**Always:** INV-1 — изолированные данные. INV-2 — отличать ошибки от успеха. INV-3 — сохранить JSONL и Dolt и совместимость со старым CLI.

**Never:** Не менять сохранение из 1.2, миграцию (1.4), статусы (2.3), рабочие базы и установленный CLI. Не запускать приложение.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| E01-REQ-05 | list/export/show | decision, proposal, незнакомый, штатный | точная строка; metadata объект/строка/null/отсутствие не мешает | INV-2: нет типа или пустой — диагностика, не task |
| E01-REQ-06 | types | core_types и system_types — объекты с name, custom_types — строки | имена только текущего проекта | отсутствие custom_types допустимо |
| INV-3 | нет types | старый CLI | прежние восемь типов | записать предупреждение |

</intent-contract>

## Code Map

- src-tauri/src/lib.rs: BdRawIssue, parse_issues_tolerant, parse_issues_jsonl_tolerant, transform_issue, bd_show; новый IPC рядом с bd_statuses и регистрация.
- app/composables/useStatuses.ts — образец привязки к useBeadsPath. app/utils/issue-form.ts уже формирует частичный diff.

## Tasks & Acceptance

**Execution:**
- [x] src-tauri/src/lib.rs, app/types/issue.ts — убрать нормализацию, проверить диагностику и матрицу чтения в Rust.
- [x] src-tauri/src/lib.rs, app/composables/useIssueTypes.ts — добавить команду и общий источник имён для активного пути.
- [x] app/components/details/IssueForm.vue, app/components/issues/{TypeBadge,TypeFilterDropdown,ExclusionFilterDropdown}.vue — заменить статические варианты, сохранить текущий тип в редакторе и нейтральный бейдж. Проверить app/composables/useFilters.ts и app/utils/issue-helpers.ts на ограничения восьмью значениями.
- [x] tests/composables/useIssueTypes.test.ts, tests/utils/issue-form.test.ts — проверить матрицу, смену проекта и переименование. CHANGELOG.md — Unreleased.

**Acceptance Criteria:**
- E01-REQ-05: WHEN открыта задача, список и карточка должны показывать тип из bd show.
- E01-REQ-05: WHEN меняется только заголовок, повторное открытие должно показать исходный тип.
- E01-REQ-06: WHEN проект объявляет proposal, редактор и оба фильтра должны предлагать его наряду с decision.
- E01-REQ-06: WHEN выбран другой проект, его варианты не должны включать чужие типы.
- INV-1: WHEN выполняются проверки CLI, они должны использовать временные HOME и проекты.
- INV-2: IF обязательный тип отсутствует, чтение должно диагностировать ошибку.
- INV-3: IF types недоступна, форма и фильтры должны сохранять старые варианты.

## Implementation Notes

- src-tauri/src/lib.rs — проверка обязательного типа, исходное значение в списке, карточке и статистике, команда bd_types и тесты.
- app/types/issue.ts, app/utils/issue-helpers.ts — строковые типы и динамические счётчики.
- app/composables/{useIssueTypes,useFilters,useCliClient}.ts — общий справочник по проекту и клиенту, явные импорты Vue для Vitest.
- IssueForm.vue, TypeBadge.vue, TypeFilterDropdown.vue и ExclusionFilterDropdown.vue — исходное имя, варианты проекта и локальный вариант редактора.
- tests/composables/useIssueTypes.test.ts, tests/utils/{dashboard-stats,issue-form}.test.ts — проверка справочника, счётчиков и переименования.
- README.md и CHANGELOG.md — описание типов проекта.

## Plan Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 2 findings — high 0, medium 2, low 0, false 0, maybe-false 0
- findings:
  - [medium] [patch] Явный cwd "." обходил BEADS_PATH. Теперь путь по умолчанию передаётся как undefined, как в useIssues.
  - [medium] [patch] При переключении клиента оставался прежний справочник. Добавлена зависимость от cliBinary и тест переключения.

### 2026-12-19 — Follow-up review
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: обе правки проверены, замечаний нет.

## Design Notes

Full: более 100 строк с тестами. Один источник вариантов вместо трёх списков. Незнакомое значение не добавлять в справочник других задач.

Проверку реальных CLI и статусы Beads ведёт основной агент. Исполнителю достаточно Vitest, vue-tsc и Cargo. Не коммитить, не менять .pi/.

## Verification

- pnpm test и pnpm exec vue-tsc --noEmit — без ошибок.
- cargo check и cargo test с --manifest-path src-tauri/Cargo.toml — без ошибок.
- Изолированные bd 1.3.4 и 1.4.0: types, create, list, export, update --title и show для decision и proposal. WKWebView проверяет владелец.

## Auto Run Result

Status: built

Типы сохранены без подмены, варианты редактора и фильтров соответствуют проекту. Файлы и назначение правок перечислены в Implementation Notes.

Quick: исправлено 2 medium (high 0, low 0), отклонено и отложено 0. Повторный проход выполнен до коммита, новых замечаний нет. Ещё один не рекомендован.

pnpm test — 523/523, cargo test — 38/38, pnpm exec vue-tsc --noEmit и cargo check без ошибок, коды 0. После добавления зависимости от клиента Vitest выявил недостающий импорт ref; исправлено и проверено повторно.
На временных HOME и проектах bd 1.3.4 и 1.4.0 проверены справочник до и после регистрации proposal и сохранность decision и proposal в list, export и show после update --title (код 0). Осталась отдельная визуальная проверка WKWebView владельцем.
