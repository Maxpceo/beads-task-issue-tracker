---
id: 3
type: story
title: "Восстановить иконки и визуальную иерархию по шести макетам Tracker"
after: []
refined: true
hitl: false
risk: low
---

# Восстановить иконки и визуальную иерархию по шести макетам Tracker

## Description

В app/components не хватает иконок сроков, Gate, Merge Slot и различий событий истории. Вернуть их в карточке, таблице и сводке, сверить метаданные. Сохранить операции, подписи и локали.

## Verification

Сверить через Tauri MCP на демонстрационных данных, проверить обе темы, узкое окно и клавиатуру, Vitest и vue-tsc.

## References

- Beads: beads-task-issue-tracker-j3nd
- [Сверка и согласованный вариант](../ux-status-colors/README.md)
- [Исходные макеты](../epic-bd-features/mockups/README.md)
