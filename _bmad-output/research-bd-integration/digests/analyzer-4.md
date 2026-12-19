### 4. Статусы, фильтры, счётчики

- **Классификация.** Восемь типов: `bug`, `task`, `feature`, `epic`, `chore`, `spike`, `story`, `milestone`. Приоритеты P0–P4. Rust заменяет неизвестный тип на `task`, некорректный приоритет на `p3`, пустой статус на `open`. Произвольные непустые статусы сохраняются.
  `app/types/issue.ts:1-4 (IssueType) @ 6dc690f`
  `src-tauri/src/lib.rs:639-668 (priority_to_string, normalize_issue_type, normalize_issue_status) @ 6dc690f`

- **Статусы.** Tauri вызывает `bd statuses`. Интерфейс объединяет встроенные и пользовательские статусы, кеширует по пути проекта; при ошибке использует семь встроенных. Workflow объединяет категории `active`, `wip`, `frozen`.
  `src-tauri/src/lib.rs:3500 (bd_statuses) @ 6dc690f`
  `app/composables/useStatuses.ts:55 (loadForPath) @ 6dc690f`
  `app/utils/workflow-statuses.ts:15 (computeWorkflowStatuses) @ 6dc690f`

- **Фильтры.** По умолчанию показывается Workflow. Последовательно применяются статус, тип, приоритет, исполнитель, метки и исключения. Для меток достаточно одного совпадения. Глобальный поиск обходит все фильтры и исключения.
  `app/utils/issue-helpers.ts:394 (filterIssues) @ 6dc690f`

- **Ключевой факт — два механизма подсчёта.** Интерфейс вычисляет KPI по переданным задачам: сначала блокировка, затем ревью, затем категории статусов. Rust отдельно получает все задачи через `bd list` и считает общее количество, распределение по типам и приоритетам; неизвестные значения пропускает в группировках.
  `app/utils/issue-helpers.ts:612 (computeStatsFromIssues) @ 6dc690f`
  `src-tauri/src/lib.rs:3417 (bd_count) @ 6dc690f`

- **Активный KPI** определяется точным совпадением набора выбранных статусов с группой; пустой выбор означает Workflow.
  `app/utils/issue-helpers.ts:728 (resolveKpiFilter) @ 6dc690f`
