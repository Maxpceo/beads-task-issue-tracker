### 1. CLI, хранилище, миграция, изменения БД

- `app/utils/bd-api.ts:701` (getBdVersion) @ 6dc690f — версия CLI; `:739` (checkBdCompatibility) — совместимость.
- `app/utils/bd-api.ts:933` (projectUsesDolt) @ 6dc690f — определение Dolt.
- `app/utils/bd-api.ts:296` (bdCheckNeedsMigration) @ 6dc690f — проверка миграции SQLite→Dolt; `:304` (bdMigrateToDolt) — запуск; `:269` (bdRepairDatabase) — ремонт схемы.
- `app/utils/bd-api.ts:354` (bdCheckChanged) @ 6dc690f — изменения mtime; `:383` (bdPollData) — пакетный опрос; `:821` (startWatching) — наблюдение.
- `app/composables/useAdaptivePolling.ts:34` (INTERVAL_TABLE) @ 6dc690f — интервалы опроса по профилям.

### 2. Загрузка задач и полей

- `app/utils/bd-api.ts:425` (bdList) @ 6dc690f — Tauri/web API; `:469` (bdReady), `:487` (bdShow).
- `app/types/issue.ts:38` (Issue) @ 6dc690f — контракт полей.
- `app/composables/useIssues.ts:189` (fetchIssues) @ 6dc690f — полный список; `:534` (fetchIssue) — детали с дополнением иерархии.
- `app/composables/useDashboard.ts:30` (prefetchReady) @ 6dc690f — предварительная загрузка ready.
- `app/utils/probe-adapter.ts:75` (normalizeIssue) @ 6dc690f — преобразование полей Probe.

### 3. Изменение задач

- `app/composables/useIssues.ts:594` (createIssue) @ 6dc690f — создание; `:613` (updateIssue) — изменение; `:643` (closeIssue) — закрытие с обновлением зависимых; `:733` (addComment) — комментарий.
- `app/types/issue.ts:99` (CreateIssuePayload) @ 6dc690f — создание; `:115` (UpdateIssuePayload) — редактирование.
- `app/components/details/IssueForm.vue:173` (form.assignee) @ 6dc690f — передача исполнителя.

### 4. Статусы, фильтры, счётчики

- `app/types/issue.ts:1` (IssueType) @ 6dc690f — типы, встроенные и произвольные статусы, P0–P4.
- `app/composables/useStatuses.ts:55` (loadForPath) @ 6dc690f — загрузка `bd_statuses`.
- `app/utils/workflow-statuses.ts:15` (computeWorkflowStatuses) @ 6dc690f — группы статусов.
- `app/utils/issue-helpers.ts:394` (filterIssues) @ 6dc690f — фильтры и исключения; `:612` (computeStatsFromIssues) — статистика; `:728` (resolveKpiFilter) — KPI.
- `app/utils/bd-api.ts:460` (bdCount) @ 6dc690f — счётчики CLI.

### 5. Зависимости и команды

- `app/utils/issue-helpers.ts:48` (linkParentsAndChildren) @ 6dc690f — явный родитель либо ID с точкой; `:99` (pruneClosedBlockers) — очистка блокировок; `:491` (groupIssues) — группировка эпиков.
- `app/utils/bd-api.ts:577` (bdAddDependency) @ 6dc690f — зависимости; `:593` (bdAvailableRelationTypes) — типы связей; `:525` (bdSearch) — поиск; `:533` (bdLabelAdd) — метки; `:614` (bdSync) — синхронизация.

### 6. Контрактные тесты

В `app/` @ 6dc690f не найдены `describe(`, `it(`, `vitest`, `jest.`. Также не найдены `bdExport`, `bd_export`, `bd export`, `claim`, `unclaim`.
