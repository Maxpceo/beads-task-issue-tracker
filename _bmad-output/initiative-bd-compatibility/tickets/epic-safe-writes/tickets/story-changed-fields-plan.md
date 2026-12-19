---
title: 'Выборочное сохранение полей и очистка заметок'
type: bugfix
ticket: 2
created: '2026-12-19'
status: built
baseline_revision: 871af209ad550c12b060df5786d0f6c92c5ce10f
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

**Traces:** E01-REQ-03, E01-REQ-04, INV-1, INV-2, INV-3

**Problem:** При переименовании форма повторно отправляет исходные поля, затирая внешнюю правку или вызывая отказ bd 1.4.0.

**Approach:** Сравнивать ввод со снимком на момент открытия, а не с обновлениями от опроса. При переименовании передавать только title. Сохранить отдельное создание, явные снятие меток, отсоединение родителя и сброс оценки в 0. На bd с 1.4 очищать только явно удалённые заметки через --clear-notes, на старом — пустым --notes. Не обходить отказ замены через --force, сохранить черновик и сообщение об ошибке из 1.1.

</intent-contract>

## Implementation Notes

Oneshot: до 100 строк новой логики и тестов, локальная замена повторяющейся инициализации формы и выбор аргументов в Rust без изменения IPC и хранилищ.

app/utils/issue-form.ts и app/components/details/IssueForm.vue: независимые копии меток, смена снимка при смене ID, пустой diff закрывает форму без записи. app/utils/bd-api.ts уже передаёт частичное обновление. В src-tauri/src/lib.rs выбор флага зависит от клиента, при неизвестной версии очистка отклоняется. Проверки в tests/utils/issue-form.test.ts и модуле tests Rust, запись в CHANGELOG.md.

## Plan Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 2 findings — high 0, medium 2, low 0, false 0, maybe-false 0
- findings:
  - [medium] [patch] Селектор скрывался для Dolt. При наличии родителя в редакторе теперь можно выбрать отсутствие родителя.
  - [medium] [patch] Явно введённый ноль при неизвестной оценке отбрасывался. Отличаем его от пустого ввода, добавлена проверка Vitest. Чтение estimated_minutes остаётся в 2.2.

### 2026-12-19 — Follow-up review
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: нет; проверены обе правки.

## Verification

- pnpm test, pnpm exec vue-tsc --noEmit: частичная правка, очистка и отсутствие правки.
- cargo check и cargo test с --manifest-path src-tauri/Cargo.toml: аргументы CLI без --force.
- Временные HOME и проекты bd 1.3.4 и 1.4.0: создание, внешняя правка, переименование, снятие меток и родителя, сброс оценки, первая запись, замена и очистка заметок с повторным show.

## Auto Run Result

Status: built

Форма отправляет только изменённые поля, очистка заметок учитывает версию bd. Файлы и назначение правок — в Implementation Notes. План фиксирует выполнение 1.2.

Quick: исправлено 2 medium (high 0, low 0), отложено и отклонено 0. Рекомендованный повторный проход выполнен до коммита, новых замечаний нет.

pnpm test — 514/514, cargo test — 35/35, vue-tsc и cargo check без ошибок, коды 0. На обоих изолированных CLI повторное show подтвердило сохранность внешней правки и заметки при переименовании, снятие меток и родителя, 0 минут и очистку заметок. Замена заметки в 1.3.4 прошла с предупреждением, в 1.4.0 ожидаемый отказ (1) оставил исходный текст. Скрипты проверок завершились с кодом 0.

WKWebView проверяется отдельно владельцем. Отсоединение подтверждено в bd; существующее восстановление иерархии по суффиксу ID в интерфейсе не изменялось.
