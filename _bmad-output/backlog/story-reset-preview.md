---
id: 5
type: story
title: "Сбрасывать прокрутку при смене задачи"
after: []
refined: true
hitl: false
risk: low
---

# Сбрасывать прокрутку при смене задачи

## Description

В app/pages/index.vue новая задача наследует прокрутку. Начинать с верха при смене ID или проекта, сохранять позицию при обновлении той же задачи.

## Verification

Повторная визуальная сверка полного окна Tauri с макетами на изолированной базе, Vitest и vue-tsc. Не закрывать до визуальной приёмки.

## References

- Beads: beads-task-issue-tracker-pbhe
- [Макеты](../epic-bd-features/mockups/README.md) · [Вариант 2](../ux-status-colors/README.md)
