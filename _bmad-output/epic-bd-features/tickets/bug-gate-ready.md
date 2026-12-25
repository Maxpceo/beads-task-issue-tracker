---
id: 7
type: bug
title: "После изменения Gate может остаться старый Ready"
parent: epic-bd-features
covers: ["REQ-18"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/02-controls.png"]
after: [6]
refined: true
hitl: false
risk: medium
severity: P2
---

# После изменения Gate может остаться старый Ready

## Description

При вытеснении проверки одной загрузкой списка старый Ready может остаться на дашборде. Проверить оба порядка ответов и успешное обновление. Сверить отсутствие ложного нуля.

## Reproduction

Tracker, изолированные данные. Добавить блокирующий Gate к задаче Ready. Завершить новое чтение списка раньше проверки записи. Повторить с новой публикацией Ready. При вытеснении проверки одной загрузкой списка старый Ready может остаться на дашборде. Источник: F2 ретроспективы.

## Cause Hypothesis

Обновление списка принимается за обновление Ready.

## Acceptance Criteria

- **BUG-01 — REQ-18:** IF a list supersedes Gate verification without newer Ready data, THEN Tracker shall mark Ready unavailable.
- **BUG-02 — REQ-18:** IF a newer Ready snapshot exists, THEN Tracker shall preserve it.
- **BUG-03 — REQ-18:** WHEN Gate verification succeeds, Tracker shall display the verified Ready selection.
- **BUG-05:** WHEN the regression test runs, it shall distinguish the original defect from the corrected behavior.
- **BUG-06:** IF current behavior already satisfies these criteria, THEN the implementer shall document reproducible evidence instead of changing code.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — ввод; INV-3 — неизвестность; INV-4 — контроль по сохранённой базе; INV-5 — сообщить об отклонениях.

## Verification

Проверить оба порядка ответов и успешное обновление. Сверить отсутствие ложного нуля. Только короткие проверки, без повторения P0–P5. Не изменять рабочие базы.

## References

- parent — _bmad-output/epic-bd-features/epic-bd-features.md, REQ-18
- architecture — _bmad-output/epic-bd-features/architecture.md, раздел 2
- retro — _bmad-output/epic-bd-features/epic-bd-features-retrospective.md, F2
- design — _bmad-output/epic-bd-features/mockups/02-controls.png

## Notes

Beads: beads-task-issue-tracker-tlvk.

Риск: устаревшая готовность.
