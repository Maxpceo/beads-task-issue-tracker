---
id: 2
type: "story"
title: "Сохранять оценку времени и идентификатор спецификации"
covers: ["E02-REQ-03","E02-REQ-04"]
invariants: ["INV-1","INV-2","INV-3"]
after: []
hitl: false
risk: "medium"
parent: "epic-consistent-reads"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Сохранять оценку времени и идентификатор спецификации

## Description

Созданная задача сохраняет оценку времени и связь со спецификацией. Beads: `beads-task-issue-tracker-q5oo.2`.

## Requirements

- **E02-REQ-03:** WHEN bd supplies estimated_minutes or estimate, Tracker shall show the provided duration in minutes.
- **E02-REQ-04:** WHEN a user creates an issue with specId, Tracker shall preserve that value across reopening.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-consistent-reads.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-q5oo.2.1` — Читать estimated_minutes и прежнее estimate. list, export и show сохраняют 45 минут для нового и старого имени поля; отсутствие оценки не подменяется нулём. Проверить изменение и явную очистку с повторным чтением.
- `beads-task-issue-tracker-q5oo.2.2` — Передать specId из формы создания в bd create. Непустой specId доходит до --spec-id и виден после открытия; пустой ввод не добавляет параметр. Проверить создание и последующую правку без потери оценки.

Verify: На обеих версиях создать задачу с оценкой 45 минут и specId, сверить карточку и bd show после повторной загрузки.

## References

[Решения](../../../architecture.md) · [Проверки 2.2](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: Повторно открыть карточку после изменения заголовка и сверить оценку и specId.
