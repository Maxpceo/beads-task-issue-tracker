---
type: epic
status: done
title: "Совместимость: согласовать карточки и дашборд с bd 1.3.4 и 1.4.0"
parent: initiative-bd-compatibility
covers: ["CAP-2"]
invariants: ["INV-1", "INV-2", "INV-3"]
sources: ["_bmad-output/initiative-bd-compatibility/initiative-bd-compatibility.md", "_bmad-output/research-bd-integration/audit.md"]
companions: ["_bmad-output/initiative-bd-compatibility/architecture.md", "_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md"]
after: ["epic-safe-writes"]
refined: true
risk: high
---

# Совместимость: согласовать карточки и дашборд с bd 1.3.4 и 1.4.0

## Description

Beads: `beads-task-issue-tracker-q5oo`. Этап 2 после надёжности. Согласовать чтение и обновление с фактическим выводом CLI, не вводить новые продуктовые функции.

## Outcome

Карточка и дашборд показывают данные выбранного проекта согласно bd.

## Invariants

- **INV-1:** Tests shall use isolated data without changing live databases, schemas or the installed CLI.
- **INV-2:** Tracker shall distinguish incomplete or failed operations from success, deletion and empty results.
- **INV-3:** Tracker shall preserve legacy JSONL and Dolt support without sending unsupported flags.

## Requirements

- **E02-REQ-01:** WHEN a user opens an issue, Tracker shall present complete available issue details without duplicates.
- **E02-REQ-02:** IF details are missing, THEN Tracker shall distinguish incomplete data from empty collections.
- **E02-REQ-03:** WHEN bd supplies estimated_minutes or estimate, Tracker shall show the provided duration in minutes.
- **E02-REQ-04:** WHEN a user creates an issue with specId, Tracker shall preserve that value across reopening.
- **E02-REQ-05:** IF a valid response omits custom_statuses, THEN Tracker shall load built-in statuses without error.
- **E02-REQ-06:** WHEN the user switches projects, Tracker shall use the selected project’s statuses and categories.
- **E02-REQ-07:** WHEN Tracker refreshes Ready, it shall match the complete bd ready ID set under identical exclusions.
- **E02-REQ-08:** IF the readiness query fails, THEN Tracker shall distinguish failure from zero ready issues.
- **E02-REQ-09:** WHEN the CLI changes embedded Dolt, Tracker shall refresh the correct project even without a current JSONL export.
- **E02-REQ-10:** IF Tracker skips sync, THEN it shall distinguish this outcome from success and failure.

## Story Coverage Matrix

| История | Beads | Требования | Ограничения |
| --- | --- | --- | --- |
| [2.1 Загружать комментарии и обратные связи в карточке](tickets/story-details.md) | beads-task-issue-tracker-q5oo.1 | E02-REQ-01, E02-REQ-02 | INV-1, INV-2, INV-3 |
| [2.2 Сохранять оценку времени и идентификатор спецификации](tickets/story-estimate-spec.md) | beads-task-issue-tracker-q5oo.2 | E02-REQ-03, E02-REQ-04 | INV-1, INV-2, INV-3 |
| [2.3 Согласовать статусы проекта, фильтры и счётчики](tickets/story-project-statuses.md) | beads-task-issue-tracker-q5oo.3 | E02-REQ-05, E02-REQ-06 | INV-1, INV-2, INV-3 |
| [2.4 Согласовать «Готово к работе» с bd ready](tickets/story-ready.md) | beads-task-issue-tracker-q5oo.4 | E02-REQ-07, E02-REQ-08 | INV-1, INV-2, INV-3 |
| [2.5 Обновлять данные встроенного Dolt без обязательного JSONL](tickets/story-external-changes.md) | beads-task-issue-tracker-q5oo.5 | E02-REQ-09, E02-REQ-10 | INV-1, INV-2, INV-3 |

## Done when

На одном наборе данных сравнить список, карточку и дашборд с bd show, statuses, types и ready после открытия и повторного опроса. Проверить старые JSONL и Dolt без неподдерживаемых флагов.

## Boundaries

Только после приёмки nhgp. Не добавлять функции этапа 3.

## References

[Инициатива](../../initiative-bd-compatibility.md) · [Решения](../../architecture.md) · [Проверки](../../../test-artifacts/test-design/test-design-bd-compatibility.md)

## Notes

- Decision: 21.12.2026 YEKT. Эпик принят Максимом после общего регрессионного ревью и исправлений f0b2ebb. Подтверждения и ограничения — в Beads q5oo. Новая политика версий не меняет исторические результаты.

- Decision: 19.12.2026. 2.4 проверяется после 2.3 из-за фильтров и категорий дашборда. Источник готовности — сам bd, не локальный вывод из статусов. Весь этап ждёт приёмки 1.
