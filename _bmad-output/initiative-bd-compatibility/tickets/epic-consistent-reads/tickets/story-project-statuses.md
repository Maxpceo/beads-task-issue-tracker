---
id: 3
type: "story"
title: "Согласовать статусы проекта, фильтры и счётчики"
covers: ["E02-REQ-05","E02-REQ-06"]
invariants: ["INV-1","INV-2","INV-3"]
after: []
hitl: false
risk: "medium"
parent: "epic-consistent-reads"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Согласовать статусы проекта, фильтры и счётчики

## Description

Форма, фильтры и счётчики используют статусы текущего проекта. Beads: `beads-task-issue-tracker-q5oo.3`.

## Requirements

- **E02-REQ-05:** IF a valid response omits custom_statuses, THEN Tracker shall load built-in statuses without error.
- **E02-REQ-06:** WHEN the user switches projects, Tracker shall use the selected project’s statuses and categories.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-consistent-reads.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-q5oo.3.1` — Принимать справочник статусов с необязательным custom_statuses. При наличии built_in_statuses отсутствие custom_statuses равно пустому списку. Некорректный ответ отличим от пустого. При смене проекта справочники не смешиваются.
- `beads-task-issue-tracker-q5oo.3.2` — Использовать статусы проекта в редакторе и статистике. Оба пользовательских статуса доступны в редакторе и фильтре; сохраняются без изменения имени. Выбор показателя и список соответствуют одной группе при одинаковых исключениях. Не приписывать всем wip смысл ревью или приёмки.

Verify: Для проекта без дополнительных статусов нет ошибки разбора. Для review:wip и acceptance:wip форма, фильтры и счётчики используют реальные значения и категории без подмен.

## References

[Решения](../../../architecture.md) · [Проверки 2.3](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: При смене проекта сверить справочники статусов и типов с bd statuses и bd types.
