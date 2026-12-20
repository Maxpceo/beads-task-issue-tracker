---
type: initiative
status: done
title: "Безопасная совместимость Tracker с bd 1.3.4 и 1.4.0"
risk: high
sources: ["_bmad-output/research-bd-integration/ROADMAP.md", "_bmad-output/research-bd-integration/audit.md"]
companions: ["_bmad-output/initiative-bd-compatibility/architecture.md", "_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md"]
---

# Безопасная совместимость Tracker с bd 1.3.4 и 1.4.0

## Description

Только первые два этапа [дорожной карты](../research-bd-integration/ROADMAP.md). Для продолжения сверить фактический статус в Beads, открыть историю по таблице эпика и прочитать [общие решения](architecture.md) и [проверки](../test-artifacts/test-design/test-design-bd-compatibility.md).

## Outcome

Пользователь не теряет правки и видит те же задачи, что CLI. Оценивать по наблюдаемому результату, не по количеству закрытых карточек.

## Capabilities

| ID | Capability | Owning Children |
| --- | --- | --- |
| CAP-1 | Запись и удаление без потери данных и ложного подтверждения | [E01](tickets/epic-safe-writes/epic-safe-writes.md) · beads-task-issue-tracker-nhgp |
| CAP-2 | Карточка и дашборд показывают данные выбранного проекта согласно bd | [E02](tickets/epic-consistent-reads/epic-consistent-reads.md) · beads-task-issue-tracker-q5oo |

## Invariants

- **INV-1:** Tests shall use isolated data without changing live databases, schemas or the installed CLI.
- **INV-2:** Tracker shall distinguish incomplete or failed operations from success, deletion and empty results.
- **INV-3:** Tracker shall use only flags supported by the selected CLI. Integration checks target the versions defined in [AGENTS.md](../../AGENTS.md).

## Done when

- Оба эпика приняты по критериям на обеих версиях, включая отказы и повторное чтение. В Beads записаны результаты и ограничения.
- Перед закрытием второго этапа предложить Максиму выбор сценариев этапа 3, не активировать их автоматически.

## Boundaries

Без обновления системного CLI, реальной миграции, нового транспорта, переделки интерфейса и реализации этапов 3–4. Никакой автоматической синхронизации двух досок.

## Notes

- Decision: 21.12.2026 YEKT. Максим принял оба этапа. Для последующих работ действуют целевые версии из AGENTS.md. Отказ от br оформлен отдельно в [истории zhnl](../backlog/story-bd-only.md).

- Decision: 19.12.2026 YEKT. Одна история BMAD на каждую из десяти существующих задач. Две подзадачи в Beads — шаги той же истории, не отдельные проекты. Не создавать новых карточек. Согласованный объём и условия приёмки сохранены.
- Статусы и назначения смотреть в Beads, не выводить из наличия файлов. BMAD отслеживает готовность спецификаций и локальные планы отдельно. Перед стартом проверять обе системы. При несовпадении не обходить блокировки; для одного исполнителя использовать порядок в tickets.toml. Подробные решения о новой функциональности — за Максимом.
- В новой копии без локальной настройки передавать `_bmad-output/initiative-bd-compatibility` в `tickets.py status` или `tickets.py next`. Исследование относится к Tracker 2.5.2, коммит 6dc690fab171ec5201adb491598b4905efe50660.
