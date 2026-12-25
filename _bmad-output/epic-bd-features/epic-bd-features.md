---
type: epic
status: done
title: "Новые возможности bd в Tracker"
sources: ["_bmad-output/research-bd-integration/ROADMAP.md","_bmad-output/research-bd-integration/audit.md","_bmad-output/research-bd-integration/matrix.md"]
companions: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md"]
after: []
refined: true
risk: high
---

# Новые возможности bd в Tracker

## Description

Этап 3 [дорожной карты](../research-bd-integration/ROADMAP.md), существующий эпик Beads `beads-task-issue-tracker-y11w`. Максим согласовал все пять направлений и макеты. Это самостоятельный эпик, а не расширение завершённой инициативы совместимости. Предшественники q5oo и zhnl закрыты. Согласование требований не означает запуск разработки.

## Outcome

Пользователь видит исполнителя и препятствия, понимает изменения карточки, управляет ожиданиями и сроками, находит задачи по данным проекта. Существующие операции не становятся ощутимо медленнее или дороже по ресурсам.

## Invariants

- **INV-1:** Tests shall use isolated projects without changing working databases, schemas or the installed CLI.
- **INV-2:** Tracker shall preserve existing data and drafts when a command fails or returns incomplete results.
- **INV-3:** Tracker shall show unavailable data separately from confirmed empty results.
- **INV-4:** Each story shall compare Tauri responsiveness and resource use with the recorded baseline.
- **INV-5:** The team shall report regressions or inconclusive comparisons to Максим immediately.

## Requirements

### 1. Видеть исполнителей, сроки захватов и владельца Merge Slot

- **REQ-01:** WHEN an issue has an assignee, Tracker shall display its name or abbreviated UUID with the full value available for copying.
- **REQ-02:** WHEN bd supplies lease details, Tracker shall show the last heartbeat and expiry for that issue in the detail panel.
- **REQ-03:** WHEN a lease expires, Tracker shall label the expiry without declaring the worker inactive.
- **REQ-04:** IF lease data is absent, THEN Tracker shall distinguish missing information from an expired lease.
- **REQ-05:** Tracker shall group assigned tasks by full assignee with task counts and lease exceptions in a collapsible dashboard section.
- **REQ-06:** WHEN the user selects an assignee, Tracker shall filter tasks by the full value until the user clears that filter.
- **REQ-07:** WHEN the user selects the Merge Slot holder, Tracker shall filter by the holder returned by bd.
- **REQ-08:** IF the slot check fails, THEN Tracker shall distinguish failure from an available slot.

### 2. Понимать и управлять ожиданиями Gate без скрытого закрытия

- **REQ-09:** WHEN a gate blocks a task, Tracker shall summarize the condition in its table row.
- **REQ-10:** Tracker shall show gate ID, type, state, reason and available target or timeout alongside other dependencies.
- **REQ-11:** WHEN the user creates a gate, Tracker shall support human, timer, gh:run, gh:pr and bead with type-specific inputs.
- **REQ-12:** WHEN Tracker opens or refreshes a task, it shall read gate state without resolving gates.
- **REQ-13:** WHEN the user previews conditions, Tracker shall use a nonmutating check with explicit project scope.
- **REQ-14:** WHEN the user confirms group resolution, Tracker shall recheck the displayed scope before reporting actual results.
- **REQ-15:** WHEN the user confirms a human decision, Tracker shall resolve only the selected human gate.
- **REQ-16:** IF a manual override lacks warning, confirmation or a nonblank reason, THEN Tracker shall refuse the override.
- **REQ-17:** WHEN the user overrides an automatic gate, Tracker shall record the reason without claiming that the condition succeeded.
- **REQ-18:** IF bd reports partial success, THEN Tracker shall distinguish confirmed changes from failures after rereading the project.

### 3. Различать изменения задачи, авторов и повторные назначения

- **REQ-19:** Tracker shall separate task details, history and assignments into three tabs.
- **REQ-20:** WHEN history opens, Tracker shall list dated events newest first with their recorded actors.
- **REQ-21:** WHEN the user expands a change, Tracker shall compare only fields with evidence of a change.
- **REQ-22:** IF the event stream lacks a comment, THEN Tracker shall identify the comment from bd comments without duplicating it.
- **REQ-23:** Tracker shall distinguish assignment periods from the number of unique nonempty assignees across consecutive versions.
- **REQ-24:** Tracker shall expose the current assignee and copyable full identifiers for assignment periods.
- **REQ-25:** IF history is incomplete, THEN Tracker shall identify unavailable data instead of inventing authors, values or totals.

### 4. Управлять сроками, откладыванием и списком просроченных задач

- **REQ-26:** WHEN the user sets, edits or clears a due date, Tracker shall preserve the task status and return schedule.
- **REQ-27:** Tracker shall show local deadlines and scheduled or indefinite deferral in the table and task details.
- **REQ-28:** WHEN the user defers work, Tracker shall support a future return time or indefinite deferral.
- **REQ-29:** IF the proposed return meets or exceeds the deadline, THEN Tracker shall warn about the conflict.
- **REQ-30:** WHEN deferring active work, Tracker shall warn about lease loss and return to open before confirmation.
- **REQ-31:** WHEN the user requests early return, Tracker shall confirm the resulting status and readiness from bd.
- **REQ-32:** Tracker shall count overdue nonclosed issues including deferred ones before display filters.
- **REQ-33:** WHEN the user clicks the overdue count, Tracker shall show the matching issues instead of the previous selection.
- **REQ-34:** WHEN bd changes a deadline externally, Tracker shall synchronize the list, open preview and count without manual reload.
- **REQ-35:** WHEN time crosses a deadline without a write, Tracker shall refresh overdue indicators without per-row timers or CLI calls.

### 5. Находить задачи по наличию и значениям полей metadata

- **REQ-36:** WHEN the user opens metadata filters, Tracker shall offer top-level keys from the current project.
- **REQ-37:** Tracker shall support key presence and exact case-sensitive value matching with typed or suggested values.
- **REQ-38:** WHEN the user combines conditions, Tracker shall preview the conjunction count before other filters.
- **REQ-39:** WHEN the user applies filters, Tracker shall show removable conditions and matched fields in the table.
- **REQ-40:** IF no issue matches, THEN Tracker shall offer a way to revise or remove the filters.
- **REQ-41:** WHEN the user edits conditions, Tracker shall evaluate loaded metadata without additional bd calls.
- **REQ-42:** WHEN the project changes, Tracker shall discard unrelated field suggestions and matches.

## Story Coverage Matrix

| Beads | История | Требования | Предшественник | Контроль |
| --- |---|---|---|---|
| `t0ks` | [1. Видеть исполнителей, сроки захватов и владельца Merge Slot](tickets/story-owners.md) | REQ-01 … REQ-08 | Нет | P0 → P1 |
| `x8p9` | [2. Понимать и управлять ожиданиями Gate без скрытого закрытия](tickets/story-gates.md) | REQ-09 … REQ-18 | 1 | P2 |
| `6xfp` | [3. Различать изменения задачи, авторов и повторные назначения](tickets/story-history.md) | REQ-19 … REQ-25 | 2 | P3 |
| `61zg` | [4. Управлять сроками, откладыванием и списком просроченных задач](tickets/story-dates.md) | REQ-26 … REQ-35 | 3 | P4 |
| `w1ro` | [5. Находить задачи по наличию и значениям полей metadata](tickets/story-metadata.md) | REQ-36 … REQ-42 | 4 | P5 + итог P0 → P5 |

Все истории соблюдают INV-1 … INV-5. Одна очередь по решению Максима: общий список, панель деталей, состояние проекта и измерения после каждого направления. Не запускать зависимую историю до закрытия предыдущей в Beads, даже если локальный план уже на проверке.

## Done when

1. Для всех пяти историй подтверждены проверки на целевых версиях по [AGENTS.md](../../AGENTS.md). В Beads записаны результаты и исключения, нет необъяснённых расхождений с CLI.
2. Есть фактическое сравнение P0–P5 и каждого этапа по [плану](test-plan.md); задержек и существенного дополнительного расхода ресурсов из-за эпика не обнаружено. При отклонениях решение остаётся за Максимом.
3. Подтверждены прежние рабочие сценарии, закрыты все пять дочерних задач. До закрытия эпика представить результат Максиму и отдельно обсудить следующий этап vegk.

## Boundaries

Без автоматического управления чужими захватами или слотом, интеграции с диалогами Pi, фонового закрытия Gate, удаления/редактирования Gate, общей оптимизации, поддержки br и автоматизации этапа 4. Исследование Pi Heartbeat iu8j не блокирует работу. Не менять принятую инициативу этапов 1–2.

## References

- [Решения и границы данных](architecture.md) · [Проверки](test-plan.md) · [Снимки и интерактивные макеты](mockups/README.md)
- [Аудит](../research-bd-integration/audit.md) · [Матрица](../research-bd-integration/matrix.md) · [Очередь](tickets/tickets.toml)
- Для сверки: `bd context --json`, `bd show y11w`, `bd ready --limit=0`, `uv run _bmad/method/scripts/tickets.py --project-root "$PWD" next _bmad-output/epic-bd-features`. Назначения и закрытие — в Beads, локальный план — в BMAD. При расхождении остановиться и выяснить причину.

## Notes

- Source conflict: F1–F4 [ретроспективы](epic-bd-features-retrospective.md) — реализация расходится с REQ-06, REQ-18, REQ-09/10, REQ-30 и INV-3.
- Decision: 2026-12-25 Максим поручил создать и выполнить четыре исправления F1–F4 по критериям A1–A4, не менять исходные требования. После истории 5 — задачи 6 → 7 → 8 → 9: общий список, опрос после записи, отображение Gate и защита записи. Одна очередь для пересекающихся изменений состояния и проверок. Только короткие проверки, без повторения длинных серий. Этап vegk не начат.
- Decision: 2026-12-25 Максим подтвердил закрытие после проверки A1–A4. [Итог ретроспективы](epic-bd-features-retrospective.md#acceptance-verdict): принято с открытыми замечаниями F5–F7 и ограничениями P5. Объём vegk согласуется отдельно.
