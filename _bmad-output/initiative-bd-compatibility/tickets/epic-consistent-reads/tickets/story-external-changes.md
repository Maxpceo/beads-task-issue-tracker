---
id: 5
type: "story"
title: "Обновлять данные встроенного Dolt без обязательного JSONL"
covers: ["E02-REQ-09","E02-REQ-10"]
invariants: ["INV-1","INV-2","INV-3"]
after: []
hitl: false
risk: "high"
parent: "epic-consistent-reads"
refined: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

# Обновлять данные встроенного Dolt без обязательного JSONL

## Description

Внешние правки видны без экспорта JSONL и без запуска сетевого обмена. Beads: `beads-task-issue-tracker-q5oo.5`.

## Requirements

- **E02-REQ-09:** WHEN the CLI changes embedded Dolt, Tracker shall refresh the correct project even without a current JSONL export.
- **E02-REQ-10:** IF Tracker skips sync, THEN it shall distinguish this outcome from success and failure.

## Invariants & Boundaries

INV-1, INV-2, INV-3 из [эпика](../epic-consistent-reads.md). Не расширять объём за пределы двух существующих шагов.

## Verification

- `beads-task-issue-tracker-q5oo.5.1` — Проверить обнаружение внешней записи в Embedded Dolt. Временная база без JSONL: изменение через CLI видно при наблюдении и при резервном опросе. Проверить устаревший экспорт и старый JSONL. Сохранить объединение событий и минимальный интервал; неопределённый путь — ошибка.
- `beads-task-issue-tracker-q5oo.5.2` — Не сообщать об успешной синхронизации, если вызов пропущен. Для распознанного Dolt пропуск не означает успешный обмен с удалённым хранилищем. Чтение не инициирует сетевую синхронизацию. Отказ отличим от пропуска, поддерживаемый старый сценарий JSONL сохранён.

Verify: После внешней записи приложение перечитывает правильный проект. Локальное обновление не выдаётся за синхронизацию с сервером.

## References

[Решения](../../../architecture.md) · [Проверки 2.5](../../../../test-artifacts/test-design/test-design-bd-compatibility.md) · [Аудит](../../../../research-bd-integration/audit.md)

## Notes

- Проверка риска: При заполненном кеше и устаревшем JSONL проверить фактический проект через редирект и результат внешней записи.
