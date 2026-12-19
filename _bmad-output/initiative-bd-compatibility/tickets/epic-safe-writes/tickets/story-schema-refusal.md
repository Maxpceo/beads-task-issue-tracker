---
id: 4
type: "story"
title: "Различать обновление схемы Dolt и перенос старого хранилища"
covers: ["E01-REQ-07","E01-REQ-08"]
invariants: ["INV-1","INV-2","INV-3"]
after: [1]
hitl: false
risk: "high"
parent: "epic-safe-writes"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Различать обновление схемы Dolt и перенос старого хранилища

## Description

Несовместимая схема не запускает разрушительный ремонт. Beads: `beads-task-issue-tracker-nhgp.5`.

## Requirements

- **E01-REQ-07:** IF bd requests migration consent, THEN Tracker shall explain the schema transition, irreversibility and external backup requirement.
- **E01-REQ-08:** IF storage or command support is uncertain, THEN Tracker shall stop migration before changing files.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-safe-writes.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-nhgp.5.1` — Распознать отказ migrate_consent и сообщить о смене схемы. На тестовом ответе 66→74 показать обе версии, необратимость и необходимость внешней резервной копии. Не запускать doctor --fix, init или миграцию; не выставлять переменные согласия. База остаётся читаемой исходным CLI.
- `beads-task-issue-tracker-nhgp.5.2` — Исключить удаление каталогов и повторную инициализацию при неопределённом хранилище. До любых изменений проверить тип проекта и поддержку операции. При неизвестном пути, неподдерживаемом флаге или отказе не удалять и не переименовывать данные, не выполнять init/import как обход. Проверить тестовые JSONL, embedded, обычный Dolt и неполный каталог с контрольным файлом.

Verify: Вместо автоматического ремонта или пустого списка показана причина отказа и необходимость отдельного решения владельца. Старые JSONL и распознанный Dolt не подвергаются разрушительным изменениям.

## References

[Решения](../../../architecture.md) · [Проверки 1.4](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: На временной базе сверить контрольный файл и возможность чтения исходной версией bd после отказа в миграции.
