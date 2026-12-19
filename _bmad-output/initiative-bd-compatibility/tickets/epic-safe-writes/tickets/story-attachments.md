---
id: 5
type: "story"
title: "Защитить вложения других задач при удалении карточки"
covers: ["E01-REQ-09","E01-REQ-10"]
invariants: ["INV-1","INV-2","INV-3"]
after: []
hitl: false
risk: "high"
parent: "epic-safe-writes"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Защитить вложения других задач при удалении карточки

## Description

Вложения других карточек не исчезают при удалении одной. Beads: `beads-task-issue-tracker-nhgp.6`.

## Requirements

- **E01-REQ-09:** IF a list is incomplete, THEN Tracker shall keep files whose owner is missing from that list.
- **E01-REQ-10:** IF deletion fails, THEN Tracker shall leave attachments intact.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-safe-writes.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-nhgp.6.1` — Не считать папку бесхозной по неполному списку. Для скрытого gate, пропущенной строки и ошибки команды отсутствие ID не разрешает удаление. Удалять только при достоверно подтверждённом отсутствии владельца; неоднозначность безопасна.
- `beads-task-issue-tracker-nhgp.6.2` — Проверить очистку после удаления на временных каталогах. В изолированном проекте удалить одну запись. Проверить вложения удалённой, обычной, скрытой и неразобранной записей после фоновой очистки. При отказе удаления ничего не чистится. Не использовать рабочие вложения.

Verify: При удалении тестовой задачи вложения остальных, включая скрытые и неразобранные, остаются на месте.

## References

[Решения](../../../architecture.md) · [Проверки 1.5](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: После завершения фоновой очистки сравнить содержимое чужих вложений, не только названия каталогов.
