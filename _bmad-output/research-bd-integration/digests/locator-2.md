### 1. Версия CLI, хранилище, миграция, изменения БД

- `docs/tauri.md:7` (bd Version Compatibility) @ 6dc690f — `parse_bd_version`, `uses_jsonl_files`, `uses_dolt_backend`, `project_uses_dolt`, флаги совместимости.
- `docs/dolt-migration.md:79` (Обнаружение в приложении) @ 6dc690f — `isDoltMigrationError`, `bd_check_needs_migration`, `bd_migrate_to_dolt`; обнаружение частичной миграции.
- `docs/tauri.md:44` (File Watcher Coalescing) @ 6dc690f — `WatcherState`, объединение событий, рекурсивное наблюдение Dolt.
- `docs/tauri.md:101` (useChangeDetection) @ 6dc690f — `beads-changed` → `pollForChanges`, обход mtime, сброс `POLL_MEMO`.

### 2. Загрузка задач и полей

- `server/utils/bd-executor.ts:22` (executeBd) @ 6dc690f — запуск CLI с `--json`; `bdList`:72, `bdShow`:108, `bdReady`:261.
- `server/api/bd/list.get.ts:33` (transformIssue) @ 6dc690f — преобразование массива.
- `server/api/bd/show/[id].get.ts:28` (transformIssue) @ 6dc690f — отдельная задача.
- `server/api/bd/ready.get.ts:19` (transformIssue) @ 6dc690f — готовые задачи.
- `server/utils/bd-transformers.ts:87` (transformIssue) @ 6dc690f — `issue_type`, `owner` → `assignee`, даты, комментарии, оценки, дополнительные поля.

### 3. Изменения задач

- `server/utils/bd-executor.ts:122` (bdCreate) @ 6dc690f — сборка аргументов; `bdUpdate`:177, `bdClose`:240, `bdCommentsAdd`:275. Назначение через `--assignee`.
- `server/api/bd/update/[id].patch.ts:27` (defineEventHandler) @ 6dc690f — передача статуса и полей обновления.
- `tests/composables/useChangeDetection.test.ts:211` (watcher) @ 6dc690f — внешнее `bd update --claim`.

### 4. Статусы, типы, фильтры, счётчики

- `server/utils/bd-transformers.ts:46` (priorityToString) @ 6dc690f — приоритеты; `normalizeIssueType`:63, `normalizeIssueStatus`:71, fallback `task`/`open`.
- `tests/composables/useStatuses.test.ts:19` (BUILTIN_FALLBACK) @ 6dc690f — семь статусов и категории.
- `tests/composables/useFilters.test.ts:71` (useFilters) @ 6dc690f — workflow, WIP, сохранение фильтров.
- `tests/utils/issue-helpers.test.ts:361` (filterIssues) @ 6dc690f — поиск, исключения, блокировки.
- `tests/utils/dashboard-stats.test.ts:224` (computeStatsFromIssues) @ 6dc690f — KPI по категориям пользовательских статусов.

### 5. Зависимости, иерархия, прочие команды

- `server/utils/bd-transformers.ts:87` (transformIssue) @ 6dc690f — `dependencies[].id`/`depends_on_id` → `blockedBy`, очистка `blocks`.
- `tests/utils/issue-helpers.test.ts:108` (getParentIdFromIssue) @ 6dc690f — явный родитель либо числовой суффикс; `groupIssues`:638, `pruneClosedBlockers`:795, `linkParentsAndChildren`:917.
- `server/utils/bd-executor.ts:247` (bdStatus) @ 6dc690f — `bdCount`:254, `bdDelete`:268 (`--force`).

### 6. Проверка контрактов

- `tests/utils/bd-transformers.test.ts:17` (transformIssue) @ 6dc690f — оба формата зависимостей, некорректные и дочерние ID.
- `tests/composables/useIssues.test.ts:204` (setLocalWriteNotifier) @ 6dc690f — успех/ошибка создания; `fetchPollData`:237 — устаревшие IPC-ответы.
- `tests/utils/issue-helpers.test.ts:956` (computeReadyIssues) @ 6dc690f — открытые задачи без блокировок.

**Не найдено:** `bd export`, реализация `--claim` в `server/`, прямой запуск CLI в рассмотренных тестах @ 6dc690f.
