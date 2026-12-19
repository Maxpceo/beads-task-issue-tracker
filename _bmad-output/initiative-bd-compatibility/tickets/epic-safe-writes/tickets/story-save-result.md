---
id: 1
type: "story"
title: "Показывать результат сохранения, подтверждённый bd"
covers: ["E01-REQ-01","E01-REQ-02"]
invariants: ["INV-1","INV-2","INV-3"]
after: []
hitl: false
risk: "high"
parent: "epic-safe-writes"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Показывать результат сохранения, подтверждённый bd

## Description

Ошибка сохранения не уничтожает введённый текст. Beads: `beads-task-issue-tracker-nhgp.2`.

## Requirements

- **E01-REQ-01:** IF bd rejects a save, THEN Tracker shall retain the draft with the rejection reason in place of success feedback.
- **E01-REQ-02:** WHEN a retry succeeds, Tracker shall show the confirmed value after reopening.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-safe-writes.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-nhgp.2.1` — Передавать причину отказа bd из stdout и stderr. Проверить JSON только в stdout, текст только в stderr и ненулевой код без текста. Ни один отказ не даёт успеха. Для пустого успешного ответа проверить результат через show; не считать отсутствие записи успехом.
- `beads-task-issue-tracker-nhgp.2.2` — Не закрывать редактор и не показывать успех после отказа. При отказе и null без подтверждения нет «Сохранено», форма сохраняет ввод и показывает причину. После исправления и успешного повтора запись видна при повторном открытии. Проверить локализации ru/en.

Verify: Отклонённая правка остаётся в форме с причиной ошибки, успешная видна после повторного открытия.

## References

[Решения](../../../architecture.md) · [Проверки 1.1](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: После пустого успешного ответа CLI проверить, что неподтверждённое повторное чтение не приводит к сообщению об успехе.
