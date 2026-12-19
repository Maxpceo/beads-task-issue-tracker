---
id: 3
type: "story"
title: "Сохранять исходные типы decision и пользовательских задач"
covers: ["E01-REQ-05","E01-REQ-06"]
invariants: ["INV-1","INV-2","INV-3"]
after: [2]
hitl: false
risk: "high"
parent: "epic-safe-writes"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Сохранять исходные типы decision и пользовательских задач

## Description

Тип задачи сохраняется от загрузки до повторной правки. Beads: `beads-task-issue-tracker-nhgp.4`.

## Requirements

- **E01-REQ-05:** WHEN Tracker reads an unfamiliar issue type, it shall preserve the original type across title edits.
- **E01-REQ-06:** WHEN a project declares custom types, Tracker shall offer them in that project’s editor and filters.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-safe-writes.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-nhgp.4.1` — Передавать тип из list, export и show без подмены. В тестах JSON и JSONL decision, proposal и неизвестный непустой тип проходят без потерь; штатные типы не меняются. Отсутствие обязательного значения диагностируется, не создаётся фиктивный task.
- `beads-task-issue-tracker-nhgp.4.2` — Использовать справочник типов конкретного проекта в форме и фильтрах. Доступны decision и объявленный proposal, сохраняются при переоткрытии и правке заголовка. Отсутствие custom_types допустимо. Незнакомое значение видно без подмены и не перезаписывается; старые CLI без types не теряют ранее поддержанные типы.

Verify: В списке, карточке и после изменения заголовка типы decision и зарегистрированный proposal совпадают с bd show. Неизвестный тип не превращается в task.

## References

[Решения](../../../architecture.md) · [Проверки 1.3](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: Сохранить проверку metadata версии 2.5.2: объект, строка, null и отсутствие поля не исключают задачу из списка.
