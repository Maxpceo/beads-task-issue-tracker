---
id: 4
type: story
title: "Управлять сроками, откладыванием и списком просроченных задач"
parent: epic-bd-features
covers: ["REQ-26","REQ-27","REQ-28","REQ-29","REQ-30","REQ-31","REQ-32","REQ-33","REQ-34","REQ-35"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/04-dates.png"]
after: [3]
refined: true
hitl: false
risk: high
---

# Управлять сроками, откладыванием и списком просроченных задач

## Description

Статус deferred не показывает дату возврата. Пользователь независимо меняет срок и откладывание, отслеживает просрочку в таблице и на дашборде. Beads: beads-task-issue-tracker-61zg.

## Requirements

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

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — сохранность ввода; INV-3 — неизвестные данные; INV-4 — сравнение с исходной версией; INV-5 — немедленное сообщение об отклонениях. Границы [эпика](../epic-bd-features.md#boundaries) обязательны.

## Verification

1. Проверить быстрый выбор, явную дату и время, изменение и снятие, локальный пояс и перевод через полночь. Отложить с датой, перенести, убрать дату без возврата, затем вернуть вручную.
2. Не принимать прошлую дату возврата. Проверить предупреждения: конфликт с дедлайном и потеря захвата in_progress. Отмена сохраняет захват. После возврата сверить assignee, статус и Ready, включая блокирующую зависимость.
3. Внешним процессом установить, перенести в прошлое и снять срок при открытой карточке. Затем без записи пересечь дедлайн. Сверить ID списка и счётчик с bd list --overdue; включить отложенную, исключить закрытую.
4. P4: сравнить простой, внешний опрос и переход по счётчику. Проверить отсутствие отдельного вызова или таймера на каждую строку.
5. Выполнить общие проверки из плана. В Beads записать команды, коды выхода, наблюдаемые результаты, ограничения и замеры. Не закрывать по результатам макета.

## References

- [Эпик](../epic-bd-features.md) · [Архитектура, раздел 4](../architecture.md) · [Проверки](../test-plan.md)
- [Как запустить макет](../mockups/README.md) · [04-dates](../mockups/04-dates.png)

