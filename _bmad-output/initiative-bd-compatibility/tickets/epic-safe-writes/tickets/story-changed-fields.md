---
id: 2
type: "story"
title: "Сохранять только изменённые поля, не затирая заметки"
covers: ["E01-REQ-03","E01-REQ-04"]
invariants: ["INV-1","INV-2","INV-3"]
after: [1]
hitl: false
risk: "high"
parent: "epic-safe-writes"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Сохранять только изменённые поля, не затирая заметки

## Description

Правка заголовка не меняет другие поля, в том числе заметки. Beads: `beads-task-issue-tracker-nhgp.3`.

## Requirements

- **E01-REQ-03:** WHEN only the title changes, Tracker shall submit only that field.
- **E01-REQ-04:** IF the user clears notes, THEN Tracker shall use a supported operation or report refusal without losing input.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-safe-writes.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-nhgp.3.1` — Отделить неизменённые поля от явной очистки. При изменении только заголовка не отправляются --notes, --type, --parent и прочие неизменённые поля. Изменённые извне данные не затираются. Явное снятие меток и отсоединение родителя работают. Не ломать создание.
- `beads-task-issue-tracker-nhgp.3.2` — Обрабатывать добавление, замену и очистку заметок по версии CLI. Проверить первичную запись, отсутствие изменений, замену и очистку в 1.3.4 и 1.4.0. В 1.4.0 очистка только по явному действию через --clear-notes; на старом CLI не посылать неподдерживаемые флаги. При отказе текст и исходные данные сохранены, нет ложного успеха.

Verify: Правка заголовка работает на обеих версиях и не меняет остальные поля. Правки заметок не теряются без предупреждения.

## References

[Решения](../../../architecture.md) · [Проверки 1.2](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: Проверить, что при замене текста нет автоматического --force, а явная очистка оценки отличима от отсутствия правки.
