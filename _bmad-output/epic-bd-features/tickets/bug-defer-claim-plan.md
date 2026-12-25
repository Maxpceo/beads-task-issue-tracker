---
title: 'Защита откладывания через обычную форму'
type: bugfix
ticket: 9
created: '2026-12-25'
status: built
baseline_revision: '48857b736d55a754fb8d7b20df3ebebd1a8fc531'
route: oneshot
route_source: pinned
risk: high
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/04-dates.png"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-30 INV-1 INV-2 INV-3 INV-4 INV-5

**Problem:** В обычной форме устаревшие данные позволяют отложить задачу после чужого захвата без предупреждения.

**Approach:** Сверять статус и исполнителя с bd перед записью deferred, при отказе исключить запись всей правки и сохранить ввод. При изменении данных показать актуальное состояние и потребовать нового подтверждения, предупредить о потере активного захвата и возврате в open. Не затрагивать правку одного заголовка.

</intent-contract>

## Implementation Notes

Задан oneshot: один сценарий, используем проверку цели из операции сроков и существующую форму. Только изолированные короткие проверки без захвата фокуса и P0–P5.

IssueForm передаёт снимок expectedClaim, useIssues сверяет bd show без сброса черновика. Для предупреждения учтены изменения исполнителя и статуса, текст в en/ru. В Rust bd_update привязывает всю правку к --if-status и --if-assignee, в том числе пустому, отказ 13 требует перечитать данные без повтора записи. Изолированно подтверждено на bd 1.3.4 и 1.4.2. Обновлены README и CHANGELOG, тесты IssueForm, useIssues и Rust. До исправления четыре проверки Vitest падали: stale-запросы доходили до bdUpdate, отказ чтения не распознавался.

## Plan Change Log

## Review Triage Log

### 2026-12-25 — Review pass
- verdicts: 1 findings — high 0, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Возврат в ту же карточку до завершения show пропускал старую отправку: тест до исправления фиксировал один bdUpdate. Теперь проверяется поколение detailRequest, записи нет.

Вложенное ревью недоступно; по поручению проведена самостоятельная проверка от формы до аргументов CLI, включая повторную отправку и смену проекта.

## Verification

- Vitest и Rust: внешнее назначение, смена исполнителя или статуса, отказ чтения, черновик, новое подтверждение и успешная запись без изменения захвата.
- `pnpm test`, `pnpm exec vue-tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, `git diff --check` — без ошибок.

## Auto Run Result

Status: built

Защищена запись deferred из обычной формы без сброса ввода. IssueForm.vue — подтверждение; issue.ts — снимок; useIssues.ts — проверка и отказ; lib.rs — условия CLI и тест; en.json и ru.json — сообщения; IssueForm.test.ts и useIssues.test.ts — регрессии; CHANGELOG.md и README.md — описание. Этот план — протокол выполнения.

Исправлено: high 0, medium 1, low 0. Отложено и отклонено 0. Follow-up review recommended: false.

Итоговые команды выше: все exit 0. Vitest 663/663, Rust 60 прошли, 4 штатно игнорируются. Отдельно в двух временных Embedded Dolt: bd 1.3.4 и 1.4.2 отказали с кодом 13 после внешнего назначения, заголовок и захват не изменились; с актуальными условиями код 0 и deferred. Окно Tauri и P0–P5 не запускались по ограничению задачи; новых выводов о производительности нет.
