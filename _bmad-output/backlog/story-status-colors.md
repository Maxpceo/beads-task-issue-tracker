---
id: 4
type: story
title: "Применить сбалансированную индикацию состояний Tracker"
after: [3]
refined: true
hitl: false
risk: low
---

# Применить сбалансированную индикацию состояний Tracker

## Description

Оформление состояний местами неразличимо. Применить вариант 2 из _bmad-output/ux-status-colors к Merge Slot, срокам, захватам, Gate и счётчикам. Убрать постоянную пульсацию обновления. Не менять пользовательские цвета статусов.

## Verification

Сверить через Tauri MCP на демонстрационных данных, проверить обе темы, узкое окно и клавиатуру, Vitest и vue-tsc.

## References

- Beads: beads-task-issue-tracker-865n
- [Сверка и согласованный вариант](../ux-status-colors/README.md)
- [Исходные макеты](../epic-bd-features/mockups/README.md)
