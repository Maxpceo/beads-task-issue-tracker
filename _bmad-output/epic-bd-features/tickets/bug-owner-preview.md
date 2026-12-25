---
id: 6
type: bug
title: "Фильтр исполнителя показывает чужую задачу под эпиком"
parent: epic-bd-features
covers: ["REQ-06"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/01-owners.png"]
after: [5]
refined: true
hitl: false
risk: medium
severity: P2
---

# Фильтр исполнителя показывает чужую задачу под эпиком

## Description

В превью виден ребёнок Bob, хотя список отфильтрован по Alice. Сравнить ID превью для разных и одинаковых исполнителей. Сверить общий прогресс до и после сброса.

## Reproduction

Tracker, изолированные данные. Эпик назначен Alice, его активный ребёнок — Bob. Выбрать Alice и свернуть эпик. В превью виден ребёнок Bob, хотя список отфильтрован по Alice. Источник: F1 ретроспективы.

## Cause Hypothesis

Превью использует всю группу вместо отобранных задач.

## Acceptance Criteria

- **BUG-01 — REQ-06:** WHEN Alice is selected, Tracker shall exclude Bob’s task from the collapsed epic preview.
- **BUG-02 — REQ-06:** WHEN Alice has a matching active child, Tracker shall preview that child.
- **BUG-03 — REQ-06:** WHEN filtering by assignee, Tracker shall preserve progress across all children.
- **BUG-05:** WHEN the regression test runs, it shall distinguish the original defect from the corrected behavior.
- **BUG-06:** IF current behavior already satisfies these criteria, THEN the implementer shall document reproducible evidence instead of changing code.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — ввод; INV-3 — неизвестность; INV-4 — контроль по сохранённой базе; INV-5 — сообщить об отклонениях.

## Verification

Сравнить ID превью для разных и одинаковых исполнителей. Сверить общий прогресс до и после сброса. Только короткие проверки, без повторения P0–P5. Не изменять рабочие базы.

## References

- parent — _bmad-output/epic-bd-features/epic-bd-features.md, REQ-06
- architecture — _bmad-output/epic-bd-features/architecture.md, раздел 1
- retro — _bmad-output/epic-bd-features/epic-bd-features-retrospective.md, F1
- design — _bmad-output/epic-bd-features/mockups/01-owners.png

## Notes

Beads: beads-task-issue-tracker-20es.

Риск: ошибка выбора исполнителя.
