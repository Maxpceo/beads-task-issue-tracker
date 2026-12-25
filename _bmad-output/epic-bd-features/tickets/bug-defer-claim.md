---
id: 9
type: bug
title: "Обычная форма может отложить задачу после чужого захвата без предупреждения"
parent: epic-bd-features
covers: ["REQ-30"]
invariants: ["INV-1","INV-2","INV-3","INV-4","INV-5"]
context: ["_bmad-output/epic-bd-features/architecture.md","_bmad-output/epic-bd-features/epic-bd-features-retrospective.md","_bmad-output/epic-bd-features/mockups/04-dates.png"]
after: [8]
refined: true
hitl: false
risk: high
severity: P1
---

# Обычная форма может отложить задачу после чужого захвата без предупреждения

## Description

Старая форма может отправить deferred, не проверив актуальный захват. Смоделировать внешнее назначение, смену исполнителя и отказ чтения. Проверить отсутствие записи, сохранность ввода и подтверждённое откладывание неизменённой задачи.

## Reproduction

Tracker, изолированные данные. Открыть обычную форму задачи open. До сохранения deferred назначить задачу другому исполнителю со статусом in_progress без обновления формы. Старая форма может отправить deferred, не проверив актуальный захват. Источник: F4 ретроспективы.

## Cause Hypothesis

Предупреждение полагается на устаревшее состояние открытой карточки.

## Acceptance Criteria

- **BUG-01 — REQ-30:** IF status or assignee changed before deferral, THEN Tracker shall reject the stale submission.
- **BUG-02 — REQ-30:** IF current ownership cannot be verified, THEN Tracker shall refuse deferral.
- **BUG-03 — REQ-30:** WHEN deferral fails, Tracker shall preserve the draft.
- **BUG-04 — REQ-30:** WHEN deferring an active claim, Tracker shall require confirmation of claim loss.
- **BUG-07 — REQ-30:** IF status or assignee changed, THEN Tracker shall request fresh confirmation before retrying deferral.
- **BUG-05:** WHEN the regression test runs, it shall distinguish the original defect from the corrected behavior.
- **BUG-06:** IF current behavior already satisfies these criteria, THEN the implementer shall document reproducible evidence instead of changing code.

## Invariants & Boundaries

INV-1 — изоляция; INV-2 — ввод; INV-3 — неизвестность; INV-4 — контроль по сохранённой базе; INV-5 — сообщить об отклонениях.

## Verification

Смоделировать внешнее назначение, смену исполнителя и отказ чтения. Проверить отсутствие записи, сохранность ввода и подтверждённое откладывание неизменённой задачи. Только короткие проверки, без повторения P0–P5. Не изменять рабочие базы.

## References

- parent — _bmad-output/epic-bd-features/epic-bd-features.md, REQ-30
- architecture — _bmad-output/epic-bd-features/architecture.md, раздел 4
- retro — _bmad-output/epic-bd-features/epic-bd-features-retrospective.md, F4
- design — _bmad-output/epic-bd-features/mockups/04-dates.png

## Notes

Beads: beads-task-issue-tracker-ootc.

Риск: потеря чужого захвата. Дополнительно: при изменении только заголовка не требовать подтверждения откладывания.
