---
id: 4
type: "story"
title: "Согласовать «Готово к работе» с bd ready"
covers: ["E02-REQ-07","E02-REQ-08"]
invariants: ["INV-1","INV-2","INV-3"]
after: [3]
hitl: false
risk: "high"
parent: "epic-consistent-reads"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Согласовать «Готово к работе» с bd ready

## Description

Ready показывает задачи, которые bd действительно считает готовыми. Beads: `beads-task-issue-tracker-q5oo.4`.

## Requirements

- **E02-REQ-07:** WHEN Tracker refreshes Ready, it shall match the complete bd ready ID set under identical exclusions.
- **E02-REQ-08:** IF the readiness query fails, THEN Tracker shall distinguish failure from zero ready issues.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-consistent-reads.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-q5oo.4.1` — Не считать готовыми review и задачи за открытым gate. Сверять ID с bd ready --limit=0, а не только количество. В примере остаётся пять задач без review:wip и blocked-by-human. Проверить acceptance:wip, открытый и закрытый блокировщик, выборку больше стандартного лимита. Ошибка команды не равна пустому списку.
- `beads-task-issue-tracker-q5oo.4.2` — Устранить расхождения Ready между загрузкой и опросом. Без смены фильтров состав списка и число Ready не скачут между загрузкой и опросом; после внешнего изменения и снятия gate совпадают с CLI для эквивалентной выборки. Проверить на обеих версиях.

Verify: На обеих версиях одинаковый набор ID готовых задач при первой загрузке, ручном обновлении и фоновом опросе.

## References

[Решения](../../../architecture.md) · [Проверки 2.4](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: Сравнить один и тот же набор ID до и после обновления при действующих исключениях.
