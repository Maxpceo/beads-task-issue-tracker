---
id: 1
type: story
title: "Видеть исполнителей, сроки захватов и владельца Merge Slot"
parent: epic-bd-features
covers: ["REQ-01","REQ-02","REQ-03","REQ-04","REQ-05","REQ-06","REQ-07","REQ-08"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/01-owners.png"]
after: []
refined: true
hitl: false
risk: medium
---

# Видеть исполнителей, сроки захватов и владельца Merge Slot

## Description

Сейчас видны назначения, но не срок захвата и владелец слота. Пользователь находит задачи исполнителя и проверяет состояние конкретного захвата без изменения bd. Beads: beads-task-issue-tracker-t0ks.

## Requirements

- **REQ-01:** WHEN an issue has an assignee, Tracker shall display its name or abbreviated UUID with the full value available for copying.
- **REQ-02:** WHEN bd supplies lease details, Tracker shall show the last heartbeat and expiry for that issue in the detail panel.
- **REQ-03:** WHEN a lease expires, Tracker shall label the expiry without declaring the worker inactive.
- **REQ-04:** IF lease data is absent, THEN Tracker shall distinguish missing information from an expired lease.
- **REQ-05:** Tracker shall group assigned tasks by full assignee with task counts and lease exceptions in a collapsible dashboard section.
- **REQ-06:** WHEN the user selects an assignee, Tracker shall filter tasks by the full value until the user clears that filter.
- **REQ-07:** WHEN the user selects the Merge Slot holder, Tracker shall filter by the holder returned by bd.
- **REQ-08:** IF the slot check fails, THEN Tracker shall distinguish failure from an available slot.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — сохранность ввода; INV-3 — неизвестные данные; INV-4 — сравнение с исходной версией; INV-5 — немедленное сообщение об отклонениях. Границы [эпика](../epic-bd-features.md#boundaries) обязательны.

## Verification

1. До первой правки приложения снять исходные показатели Tauri по P0. Без воспроизводимой базы сравнения остановиться и сообщить Максиму.
2. Два UUID с одинаковым началом, имя и пустое назначение: сверить группировку, счётчики, копирование и сброс. Один UUID с двумя разными сроками — не обобщать просрочку на всю сессию.
3. Сверить список и карточку до и после внешнего изменения; отдельно показать действующий, истёкший и отсутствующий захват. Слот свободен / занят / недоступен — три разных состояния. Чтение не создаёт слот.
4. P1: сравнить опрос и фильтрацию с P0, включая проект без слота.
5. Выполнить общие проверки из плана. В Beads записать команды, коды выхода, наблюдаемые результаты, ограничения и замеры. Не закрывать по результатам макета.

## References

- [Эпик](../epic-bd-features.md) · [Архитектура, раздел 1](../architecture.md) · [Проверки](../test-plan.md)
- [Как запустить макет](../mockups/README.md) · [01-owners](../mockups/01-owners.png)

