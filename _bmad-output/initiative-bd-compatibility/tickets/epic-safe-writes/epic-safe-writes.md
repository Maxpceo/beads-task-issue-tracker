---
type: epic
status: done
title: "Надёжность: защитить данные и сохранение при работе с bd 1.3.4 и 1.4.0"
parent: initiative-bd-compatibility
covers: ["CAP-1"]
invariants: ["INV-1", "INV-2", "INV-3"]
sources: ["_bmad-output/initiative-bd-compatibility/initiative-bd-compatibility.md", "_bmad-output/research-bd-integration/audit.md"]
companions: ["_bmad-output/initiative-bd-compatibility/architecture.md", "_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md"]
after: []
refined: true
risk: high
---

# Надёжность: защитить данные и сохранение при работе с bd 1.3.4 и 1.4.0

## Description

Beads: `beads-task-issue-tracker-nhgp`. Этап 1. Пользователь отличает успешную запись от отказа. Редактирование, диагностика и уборка не меняют посторонние данные.

## Outcome

Запись и удаление без потери данных и ложного подтверждения.

## Invariants

- **INV-1:** Tests shall use isolated data without changing live databases, schemas or the installed CLI.
- **INV-2:** Tracker shall distinguish incomplete or failed operations from success, deletion and empty results.
- **INV-3:** Tracker shall preserve legacy JSONL and Dolt support without sending unsupported flags.

## Requirements

- **E01-REQ-01:** IF bd rejects a save, THEN Tracker shall retain the draft with the rejection reason in place of success feedback.
- **E01-REQ-02:** WHEN a retry succeeds, Tracker shall show the confirmed value after reopening.
- **E01-REQ-03:** WHEN only the title changes, Tracker shall submit only that field.
- **E01-REQ-04:** IF the user clears notes, THEN Tracker shall use a supported operation or report refusal without losing input.
- **E01-REQ-05:** WHEN Tracker reads an unfamiliar issue type, it shall preserve the original type across title edits.
- **E01-REQ-06:** WHEN a project declares custom types, Tracker shall offer them in that project’s editor and filters.
- **E01-REQ-07:** IF bd requests migration consent, THEN Tracker shall explain the schema transition, irreversibility and external backup requirement.
- **E01-REQ-08:** IF storage or command support is uncertain, THEN Tracker shall stop migration before changing files.
- **E01-REQ-09:** IF a list is incomplete, THEN Tracker shall keep files whose owner is missing from that list.
- **E01-REQ-10:** IF deletion fails, THEN Tracker shall leave attachments intact.

## Story Coverage Matrix

| История | Beads | Требования | Ограничения |
| --- | --- | --- | --- |
| [1.1 Показывать результат сохранения, подтверждённый bd](tickets/story-save-result.md) | beads-task-issue-tracker-nhgp.2 | E01-REQ-01, E01-REQ-02 | INV-1, INV-2, INV-3 |
| [1.2 Сохранять только изменённые поля, не затирая заметки](tickets/story-changed-fields.md) | beads-task-issue-tracker-nhgp.3 | E01-REQ-03, E01-REQ-04 | INV-1, INV-2, INV-3 |
| [1.3 Сохранять исходные типы decision и пользовательских задач](tickets/story-issue-types.md) | beads-task-issue-tracker-nhgp.4 | E01-REQ-05, E01-REQ-06 | INV-1, INV-2, INV-3 |
| [1.4 Различать обновление схемы Dolt и перенос старого хранилища](tickets/story-schema-refusal.md) | beads-task-issue-tracker-nhgp.5 | E01-REQ-07, E01-REQ-08 | INV-1, INV-2, INV-3 |
| [1.5 Защитить вложения других задач при удалении карточки](tickets/story-attachments.md) | beads-task-issue-tracker-nhgp.6 | E01-REQ-09, E01-REQ-10 | INV-1, INV-2, INV-3 |

## Done when

На временных базах обеих версий проверить отказ записи и повторное чтение, сохранность типа и вложений, открытие старой схемы без автоматической миграции. Не обновлять системный bd, не мигрировать рабочие проекты.

## Boundaries

Не менять схему рабочих баз и не обходить отказы CLI.

## References

[Инициатива](../../initiative-bd-compatibility.md) · [Решения](../../architecture.md) · [Проверки](../../../test-artifacts/test-design/test-design-bd-compatibility.md)

## Notes

- Decision: 19.12.2026. 1.2 использует результат сохранения из 1.1; 1.3 требует выборочной записи из 1.2 для проверки формы; 1.4 использует разбор отказов из 1.1. Независимые шаги в Beads сохраняют прежние связи.
