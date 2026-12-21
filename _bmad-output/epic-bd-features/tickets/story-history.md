---
id: 3
type: story
title: "Различать изменения задачи, авторов и повторные назначения"
parent: epic-bd-features
covers: ["REQ-19","REQ-20","REQ-21","REQ-22","REQ-23","REQ-24","REQ-25"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/03-history.png"]
after: [2]
refined: true
hitl: false
risk: medium
---

# Различать изменения задачи, авторов и повторные назначения

## Description

Локальные уведомления не заменяют историю bd. Пользователь сравнивает значения и видит, кто правил задачу и кому её передавали. Beads: beads-task-issue-tracker-6xfp.

## Requirements

- **REQ-19:** Tracker shall separate task details, history and assignments into three tabs.
- **REQ-20:** WHEN history opens, Tracker shall list dated events newest first with their recorded actors.
- **REQ-21:** WHEN the user expands a change, Tracker shall compare only fields with evidence of a change.
- **REQ-22:** IF the event stream lacks a comment, THEN Tracker shall identify the comment from bd comments without duplicating it.
- **REQ-23:** Tracker shall distinguish assignment periods from the number of unique nonempty assignees across consecutive versions.
- **REQ-24:** Tracker shall expose the current assignee and copyable full identifiers for assignment periods.
- **REQ-25:** IF history is incomplete, THEN Tracker shall identify unavailable data instead of inventing authors, values or totals.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — сохранность ввода; INV-3 — неизвестные данные; INV-4 — сравнение с исходной версией; INV-5 — немедленное сообщение об отклонениях. Границы [эпика](../epic-bd-features.md#boundaries) обязательны.

## Verification

1. Воспроизвести B → A → B, в промежутках менять заметки и метки, другой автор меняет приоритет. Получить 3 периода и 2 исполнителя; повторные снимки одного назначения не добавляют период.
2. Сверить раскрытие «Было и стало» для нескольких полей с old_value/new_value. Отсутствие ключа в частичном обновлении не означает удаления. Показать комментарий один раз.
3. Проверить пустую историю, ошибку и быструю смену задач; запоздалый ответ не попадает в чужую карточку. Проверить копирование UUID.
4. P3: сравнить смену карточек и открытие длинной истории; без открытия вкладки не читать историю всего списка.
5. Выполнить общие проверки из плана. В Beads записать команды, коды выхода, наблюдаемые результаты, ограничения и замеры. Не закрывать по результатам макета.

## References

- [Эпик](../epic-bd-features.md) · [Архитектура, раздел 3](../architecture.md) · [Проверки](../test-plan.md)
- [Как запустить макет](../mockups/README.md) · [03-history](../mockups/03-history.png)

