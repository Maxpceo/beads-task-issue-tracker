---
id: 2
type: story
title: "Понимать и управлять ожиданиями Gate без скрытого закрытия"
parent: epic-bd-features
covers: ["REQ-09","REQ-10","REQ-11","REQ-12","REQ-13","REQ-14","REQ-15","REQ-16","REQ-17","REQ-18"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/test-plan.md","_bmad-output/epic-bd-features/mockups/README.md","_bmad-output/epic-bd-features/mockups/02-gates.png","_bmad-output/epic-bd-features/mockups/02-controls.png"]
after: [1]
refined: true
hitl: false
risk: high
---

# Понимать и управлять ожиданиями Gate без скрытого закрытия

## Description

Обычные зависимости и Ready уже работают. Пользователь видит причину ожидания и явно выбирает, что проверить или закрыть. Beads: beads-task-issue-tracker-x8p9.

## Requirements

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

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — сохранность ввода; INV-3 — неизвестные данные; INV-4 — сравнение с исходной версией; INV-5 — немедленное сообщение об отклонениях. Границы [эпика](../epic-bd-features.md#boundaries) обязательны.

## Verification

1. На изолированной задаче добавить human с причиной и timer. Проверить обе строки, отдельную обычную зависимость и отсутствие задачи в Ready. Создать также gh:run, gh:pr, bead; сопоставить ID целей.
2. Истёкший таймер остаётся открытым до применения. Обновление, предпросмотр и отмена не меняют ни одну карточку; изменение условий между проверками отражается при применении.
3. Группа включает вторую задачу: показать охват до записи. Проверить отказ GitHub, частичный результат и повторное чтение Ready. Групповая команда не подтверждает human.
4. Подтвердить только один human. Для автоматического Gate отмена и пробелы не закрывают его; после подтверждения проверить причину в bd. При отказе сохранить ввод.
5. P2: сравнить фоновые вызовы, открытие карточки и время возврата в простой после проверки.
6. Выполнить общие проверки из плана. В Beads записать команды, коды выхода, наблюдаемые результаты, ограничения и замеры. Не закрывать по результатам макета.

## References

- [Эпик](../epic-bd-features.md) · [Архитектура, раздел 2](../architecture.md) · [Проверки](../test-plan.md)
- [Как запустить макет](../mockups/README.md) · [02-gates](../mockups/02-gates.png) · [02-controls](../mockups/02-controls.png)

