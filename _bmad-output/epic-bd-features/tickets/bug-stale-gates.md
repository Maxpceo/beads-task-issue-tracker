---
id: 8
type: bug
title: "Сохранённые ожидания Gate выглядят актуальными при неполном чтении"
parent: epic-bd-features
covers: ["REQ-09","REQ-10"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/02-gates.png"]
after: [7]
refined: true
hitl: false
risk: medium
severity: P2
---

# Сохранённые ожидания Gate выглядят актуальными при неполном чтении

## Description

Таблица представляет прошлую причину ожидания как актуальную при неизвестном счётчике карточки. Проверить таблицу, свёрнутый эпик и карточку при переходах полный → неполный → полный, включая подтверждённое отсутствие Gate.

## Reproduction

Tracker, изолированные данные. Загрузить открытый Gate, затем неполный ответ без сведений об ожиданиях, затем полный ответ. Таблица представляет прошлую причину ожидания как актуальную при неизвестном счётчике карточки. Источник: F3 ретроспективы.

## Cause Hypothesis

Признак неполноты теряется на пути к строкам и отдельным ожиданиям.

## Acceptance Criteria

- **BUG-01 — REQ-09:** WHEN a partial response retains previous Gates, Tracker shall mark the table summary as unverified.
- **BUG-02 — REQ-10:** WHEN retained Gates are unverified, Tracker shall mark their card entries as unverified.
- **BUG-03 — REQ-10:** WHEN complete data returns, Tracker shall show current Gate states without the stale warning.
- **BUG-04 — INV-3:** WHEN Gate data is stale, Tracker shall use the same warning in both views.
- **BUG-05:** WHEN the regression test runs, it shall distinguish the original defect from the corrected behavior.
- **BUG-06:** IF current behavior already satisfies these criteria, THEN the implementer shall document reproducible evidence instead of changing code.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — ввод; INV-3 — неизвестность; INV-4 — контроль по сохранённой базе; INV-5 — сообщить об отклонениях.

## Verification

Проверить таблицу, свёрнутый эпик и карточку при переходах полный → неполный → полный, включая подтверждённое отсутствие Gate. Только короткие проверки, без повторения P0–P5. Не изменять рабочие базы.

## References

- parent — _bmad-output/epic-bd-features/epic-bd-features.md, REQ-09, REQ-10
- architecture — _bmad-output/epic-bd-features/architecture.md, раздел 2
- retro — _bmad-output/epic-bd-features/epic-bd-features-retrospective.md, F3
- design — _bmad-output/epic-bd-features/mockups/02-gates.png

## Notes

Beads: beads-task-issue-tracker-qqpu.

Риск: неподтверждённое ожидание.
