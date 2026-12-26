---
id: 6
type: story
title: "Свернуть пустой Gate до одной строки"
after: []
refined: true
hitl: false
risk: low
---

# Свернуть пустой Gate до одной строки

## Description

В IssueGates.vue пустой блок занимает 156 px. Оставить заголовок, добавление и меню проверки всего проекта. Не скрывать ошибки, неполноту, предупреждения и подтверждения.

## Verification

Повторная визуальная сверка полного окна Tauri с макетами на изолированной базе, Vitest и vue-tsc. Не закрывать до визуальной приёмки.

## References

- Beads: beads-task-issue-tracker-kl5f
- [Макеты](../epic-bd-features/mockups/README.md) · [Вариант 2](../ux-status-colors/README.md)
