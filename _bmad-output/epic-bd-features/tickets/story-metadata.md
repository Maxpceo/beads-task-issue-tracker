---
id: 5
type: story
title: "Находить задачи по наличию и значениям полей metadata"
parent: epic-bd-features
covers: ["REQ-36","REQ-37","REQ-38","REQ-39","REQ-40","REQ-41","REQ-42"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/05-metadata.png"]
after: [4]
refined: true
hitl: false
risk: medium
---

# Находить задачи по наличию и значениям полей metadata

## Description

Карточка уже показывает metadata, но текстовый поиск не решает задачу отбора по полям. Пользователь комбинирует точные условия без ввода CLI-команд. Beads: beads-task-issue-tracker-w1ro.

## Requirements

- **REQ-36:** WHEN the user opens metadata filters, Tracker shall offer top-level keys from the current project.
- **REQ-37:** Tracker shall support key presence and exact case-sensitive value matching with typed or suggested values.
- **REQ-38:** WHEN the user combines conditions, Tracker shall preview the conjunction count before other filters.
- **REQ-39:** WHEN the user applies filters, Tracker shall show removable conditions and matched fields in the table.
- **REQ-40:** IF no issue matches, THEN Tracker shall offer a way to revise or remove the filters.
- **REQ-41:** WHEN the user edits conditions, Tracker shall evaluate loaded metadata without additional bd calls.
- **REQ-42:** WHEN the project changes, Tracker shall discard unrelated field suggestions and matches.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — сохранность ввода; INV-3 — неизвестные данные; INV-4 — сравнение с исходной версией; INV-5 — немедленное сообщение об отклонениях. Границы [эпика](../epic-bd-features.md#boundaries) обязательны.

## Verification

1. Сравнить с bd list и bd search на одинаковой выборке. Проверить worktree, base_branch=main И stage=review, feature/a против feature/abc и FEATURE/A, отсутствующий ключ и значения 2 / true.
2. Сопоставить предварительное количество с результатом после стандартных фильтров, проверить совпавшие поля, снятие одного условия, общий сброс и пустой результат. Проверить смену проекта без утечки подсказок.
3. Данные без metadata и устаревшие строки не ломают таблицу. Проверить внешний апдейт значения. Не требовать схемы Pi и путей к вложенным полям.
4. P5: сравнить поиск и ввод условий, подтвердить отсутствие запросов при наборе. Выполнить итоговое сравнение P0 → P5 по всем пяти направлениям и сообщить результат до приёмки.
5. Выполнить общие проверки из плана. В Beads записать команды, коды выхода, наблюдаемые результаты, ограничения и замеры. Не закрывать по результатам макета.

## References

- [Эпик](../epic-bd-features.md) · [Архитектура, раздел 5](../architecture.md) · [Проверки](../test-plan.md)
- [Как запустить макет](../mockups/README.md) · [05-metadata](../mockups/05-metadata.png)

