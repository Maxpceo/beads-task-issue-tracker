---
id: 1
type: "story"
title: "Загружать комментарии и обратные связи в карточке"
covers: ["E02-REQ-01","E02-REQ-02"]
invariants: ["INV-1","INV-2","INV-3"]
after: []
hitl: false
risk: "high"
parent: "epic-consistent-reads"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Загружать комментарии и обратные связи в карточке

## Description

В карточке видны комментарии и обе стороны блокировки. Beads: `beads-task-issue-tracker-q5oo.1`.

## Requirements

- **E02-REQ-01:** WHEN a user opens an issue, Tracker shall present complete available issue details without duplicates.
- **E02-REQ-02:** IF details are missing, THEN Tracker shall distinguish incomplete data from empty collections.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-consistent-reads.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-q5oo.1.1` — Запрашивать недостающие данные при открытии задачи. При одном комментарии и одной обратной зависимости обе коллекции заполнены. Неполный ответ отличим от пустого. Для неподдерживающего CLI не передаются неизвестные флаги. Не запрашивать детали для каждой строки списка.
- `beads-task-issue-tracker-q5oo.1.2` — Сохранять полноту карточки после комментария и обновления. Новый комментарий виден сразу и после переоткрытия. При обновлении списка карточка не обнуляет загруженные данные. Видны обе стороны blocks и родитель с потомками без дублей. Ошибка загрузки не показывается как ноль комментариев.

Verify: В карточке видны записанный комментарий, что блокирует задачу и какие задачи она блокирует. Отсутствие загрузки не выглядит как отсутствие данных.

## References

[Решения](../../../architecture.md) · [Проверки 2.1](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: После повторного открытия сверить число комментариев с загруженными телами, а не только со счётчиком.
