---
title: 'Интеграция с Beads в Tracker 2.5.2'
type: codebase
ask: 'Как устроена поддержка bd?'
repository: '.'
commit: '6dc690fab171ec5201adb491598b4905efe50660'
branch: main
status: complete
validation: normal
claims: {"verified":16}
created: '2026-12-19'
updated: '2026-12-19'
---

# Интеграция с Beads в Tracker 2.5.2

См. также [выводы аудита](audit.md) и [матрицу команд](matrix.md).

## Краткие выводы

В настольном приложении интерфейс передаёт запросы через Tauri в Rust, а тот запускает CLI [1]. Приложение определяет хранилище по файлам проекта (§ 1). Для списка, карточки и опроса используются разные запросы (§ 2). При сохранении форма повторно передаёт значения полей, а ошибка не всегда останавливает уведомление об успехе (§ 3). При удалении проверяется не весь набор записей (§ 5 и «Пересечения»). Тесты в репозитории моделируют вывод; сравнение с настоящими ответами bd [2] [3] вынесено в отдельный аудит.

## Вопросы

1. Как определяются версия CLI, хранилище, миграция и изменения базы?
2. Как задачи и их поля попадают из list, export, show, ready в приложение?
3. Как выполняются создание, редактирование, закрытие, комментарии и действия исполнителей?
4. Как интерфейс определяет статусы, типы, приоритеты, фильтры и счётчики?
5. Как приложение представляет зависимости, иерархию и прочие команды bd?
6. Как тесты проверяют соответствие контрактам bd?

## 1. CLI, хранилище, миграция, изменения БД

- **Версия CLI.** Tauri запускает `--version` из временного каталога, определяет клиент `bd`/`br`, разбирает версию и кеширует результат. Ошибка запуска или разбора даёт `None`. `src-tauri/src/lib.rs:1210 (get_cli_client_info) @ 6dc690f`.
- **Ключевой факт: версия CLI не определяет фактическое хранилище проекта.** Для `br` и `bd < 0.50` Dolt исключён. Иначе проверяются `.dolt/`, `embeddeddolt/` либо сочетание `backend: dolt` в `metadata.json` и `dolt/<name>/.dolt/`. `src-tauri/src/lib.rs:1355 (project_uses_dolt) @ 6dc690f`.
- **Необходимость миграции.** Только для `bd ≥ 0.50`, если Dolt ещё не обнаружен, но существует незавершённый `dolt/`, непустой JSONL или `beads.db`. Пустой проект миграции не требует. `src-tauri/src/lib.rs:1999 (bd_check_needs_migration) @ 6dc690f`.
- **Выполнение.** Проверяются каталог и версия, удаляется незавершённый `dolt/`, запускается `bd migrate --to-dolt --yes`. При неудаче — `init` и импорт JSONL; без данных — только `init`. `src-tauri/src/lib.rs:2087 (bd_migrate_to_dolt) @ 6dc690f`.
- **Изменения БД.** Опрос сравнивает mtime с кешем проекта; первая проверка и отсутствие БД тоже возвращают `true`. `src-tauri/src/lib.rs:3286 (bd_check_changed) @ 6dc690f`.
- **Файловые события.** Наблюдатель объединяет события, для Dolt работает рекурсивно. Фронтенд принимает `beads-changed`. `src-tauri/src/lib.rs:5455 (start_watching) @ 6dc690f`; `app/composables/useChangeDetection.ts:135 (start) @ 6dc690f`.


## 2. Загрузка задач и полей

- **Вход:** `fetchIssues` запрашивает все задачи через `bdList({ includeAll: true })`. Tauri передаёт запрос Rust-команде `bd_list`.
  `app/composables/useIssues.ts:200 (fetchIssues) @ 6dc690f`
  `app/utils/bd-api.ts:425 (bdList) @ 6dc690f`

- **Ключевой факт:** для `bd ≥ 1.0` и `br` предусмотрен `export` ради полноты полей, фильтрация локальная. При `include_all` без поддержки `--all` возвращается результат двух `list`, без `export`.
  `src-tauri/src/lib.rs:1315 (should_use_export) @ 6dc690f`
  `src-tauri/src/lib.rs:3342 (bd_list) @ 6dc690f`

- **Разбор:** `list`/`ready` возвращают JSON-массив, `export` — JSONL. Повреждённые записи пропускаются; невалидный JSON-массив вызывает ошибку.
  `src-tauri/src/lib.rs:879 (parse_issues_tolerant) @ 6dc690f`
  `src-tauri/src/lib.rs:939 (parse_issues_jsonl_tolerant) @ 6dc690f`

- **Поля:** `BdRawIssue → Issue`: нормализуются тип, статус, приоритет; переносятся исполнитель, метки, даты, комментарии; собираются связи и иерархия.
  `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f`

- **Детали:** `show` принимает объект или первый элемент массива; отсутствие задачи даёт `null`. Фронтенд дополняет иерархию из загруженного списка.
  `src-tauri/src/lib.rs:3509 (bd_show) @ 6dc690f`
  `app/composables/useIssues.ts:534 (fetchIssue) @ 6dc690f`

- **Готовность:** отдельный запрос запускает `ready`. Пакетное обновление вычисляет готовность локально из `list --all`, иначе вызывает `ready` отдельно.
  `src-tauri/src/lib.rs:3477 (bd_ready) @ 6dc690f`
  `src-tauri/src/lib.rs:2954 (bd_poll_data) @ 6dc690f`


## 3. Изменение задач

В настольной версии `useIssues` вызывает адаптер `bd-api`, который через Tauri `invoke` передаёт данные и каталог проекта Rust-командам, запускающим CLI.

- **Создание:** `bd create` получает заголовок и дополнительные поля. Новая задача помечается в интерфейсе, список перезагружается.
  `app/utils/bd-api.ts:496 (bdCreate) @ 6dc690f`
  `src-tauri/src/lib.rs:3555 (bd_create) @ 6dc690f`
  `app/composables/useIssues.ts:594 (createIssue) @ 6dc690f`

- **Редактирование:** `bd update` передаёт указанные поля, включая статус. При пустом ответе выполняется `bd show`. Список и выбранная задача обновляются локально.
  `src-tauri/src/lib.rs:3623 (bd_update) @ 6dc690f`
  `app/composables/useIssues.ts:613 (updateIssue) @ 6dc690f`

- **Закрытие:** после `close` перезагружается список, повторно запрашиваются зависимые задачи и очищаются закрытые блокировщики.
  `src-tauri/src/lib.rs:3749 (bd_close) @ 6dc690f`
  `app/composables/useIssues.ts:643 (closeIssue) @ 6dc690f`

- **Комментарии:** `comments add` получает ID и текст; выбранная задача перечитывается.
  `src-tauri/src/lib.rs:3853 (bd_comments_add) @ 6dc690f`
  `app/composables/useIssues.ts:733 (addComment) @ 6dc690f`

**Исполнитель:** назначение исполнителя реализовано полем `assignee` через `--assignee` при создании и редактировании. Отдельный `--claim` в проверенном пути настольного приложения не найден; тест описывает внешнюю команду.

`app/components/details/IssueForm.vue:173 (handleSubmit) @ 6dc690f`
`src-tauri/src/lib.rs:3571 (bd_create) @ 6dc690f`
`src-tauri/src/lib.rs:3650 (bd_update) @ 6dc690f`
`tests/composables/useChangeDetection.test.ts:211 (watcher) @ 6dc690f`


## 4. Статусы, фильтры, счётчики

- **Классификация.** Восемь типов: `bug`, `task`, `feature`, `epic`, `chore`, `spike`, `story`, `milestone`. Приоритеты P0–P4. Rust заменяет неизвестный тип на `task`, некорректный приоритет на `p3`, пустой статус на `open`. Произвольные непустые статусы сохраняются.
  `app/types/issue.ts:1 (IssueType) @ 6dc690f`
  `src-tauri/src/lib.rs:639 (priority_to_string) @ 6dc690f`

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


## 5. Зависимости, иерархия и команды bd

- **Ключевой факт:** приложение разделяет связи на блокировки (`blocks`), иерархию (`parent-child`) и прочие `Relation`. У записи есть направление, но ключ дедупликации включает только ID и тип. `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f`.
- Блокировщики собираются из `blocked_by`, `dependencies[].id` и `depends_on_id`. Фронтенд удаляет из `blockedBy`/`blocks` закрытые, пустые и содержащие `:` ID, сохраняя неизвестные корректные ID. `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f`; `app/utils/issue-helpers.ts:99 (pruneClosedBlockers) @ 6dc690f`.
- Родитель определяется по `parent.id`, иначе отбрасывается последний числовой суффикс после точки. Дочерние задачи собираются локально, эпики группируются с учётом пагинации. `app/utils/issue-helpers.ts:178 (getParentIdFromIssue) @ 6dc690f`; `app/utils/issue-helpers.ts:48 (linkParentsAndChildren) @ 6dc690f`; `app/utils/issue-helpers.ts:491 (groupIssues) @ 6dc690f`.
- Управление связями доступно только через Tauri: `invoke` → Rust → `bd dep add/remove`; типизированная связь добавляется через `--type`. `app/utils/bd-api.ts:577 (bdAddDependency) @ 6dc690f`; `src-tauri/src/lib.rs:3862 (bd_dep_add) @ 6dc690f`.
- Для `br` доступны семь общих типов; `bd` дополнительно поддерживает `tracks`, `until`, `validates`. `src-tauri/src/lib.rs:3898 (bd_available_relation_types) @ 6dc690f`.
- Прочие команды: поиск с разбором JSON, добавление/снятие меток, комментарии, удаление с `--force`, опциональным `--hard`, последующей синхронизацией и очисткой вложений. `src-tauri/src/lib.rs:3773 (bd_search) @ 6dc690f`. Явная синхронизация — `app/utils/bd-api.ts:614 (bdSync) @ 6dc690f`.


## 6. Как тесты проверяют соответствие контрактам bd?

**Ключевой факт:** тесты настольного приложения проверяют контракт на синтетических данных, моделирующих вывод CLI. Один набор задач проходит через парсеры `list` (JSON) и `export` (JSONL), затем через `transform_issue`. Проверяется сохранность статуса и нормализация `metadata`: объект, строка, отсутствующее поле и `null`.
`src-tauri/src/lib.rs:6040 (issue_metadata_survives_list_and_export) @ 6dc690f`

- **Версии CLI:** `bd` 0.57 не использует export, версии 1 и 2 используют; неизвестный клиент отключает export.
  `src-tauri/src/lib.rs:6009 (tests) @ 6dc690f`
- **Устойчивость парсинга:** из смешанного JSONL извлекаются три задачи; записи `memory`, повреждённый JSON и пустые строки пропускаются.
  `src-tauri/src/lib.rs:6086 (test_parse_issues_jsonl_tolerant_mixed_input) @ 6dc690f`
- **Зависимости:** для форматов `list` и `show` проверяется исключение некорректных ID при сохранении валидных блокировок.
  `src-tauri/src/lib.rs:6318 (test_transform_issue_drops_malformed_depends_on_id_from_blocked_by) @ 6dc690f`
- **Готовность:** открытый блокировщик исключает зависимую задачу из ready.
  `src-tauri/src/lib.rs:6420 (test_compute_ready_with_open_blocker) @ 6dc690f`
- **IPC:** подменённый `bdPollData` позволяет проверить отбрасывание устаревшего ответа после смены проекта.
  `tests/composables/useIssues.test.ts:237 (fetchPollData) @ 6dc690f`

**Не найдено:** `git grep 'Command::'` в модуле Rust-тестов `src-tauri/src/lib.rs:6001 (tests) @ 6dc690f` — прямой запуск реального CLI.


## Пересечения

- Чтение и запись: тип вне перечня становится `task` при чтении, форма отправляет тип при сохранении. Рабочие заметки отправляются даже пустыми. `src-tauri/src/lib.rs:653 (normalize_issue_type) @ 6dc690f`, `app/components/details/IssueForm.vue:167 (handleSubmit) @ 6dc690f`, `src-tauri/src/lib.rs:3623 (bd_update) @ 6dc690f`.
- `updateIssue` перехватывает ошибку и возвращает `null`. `handleSaveIssue` не проверяет результат и после повторного чтения сообщает об успехе. `app/composables/useIssues.ts:613 (updateIssue) @ 6dc690f`, `app/pages/index.vue:776 (handleSaveIssue) @ 6dc690f`.
- Запрос карточки не включает дополнительные флаги, при отсутствии массива комментариев возвращается пустой массив. `src-tauri/src/lib.rs:3509 (bd_show) @ 6dc690f`, `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f`.
- При опросе передаётся пустая карта категорий, неизвестный статус считается активным, отсутствующий в списке блокировщик — закрытым. `src-tauri/src/lib.rs:2871 (bd_poll_data) @ 6dc690f`, `src-tauri/src/lib.rs:2788 (resolve_status_category) @ 6dc690f`, `src-tauri/src/lib.rs:2816 (compute_ready_from) @ 6dc690f`.
- Удаление запускает фоновую очистку каталогов вложений. Для очистки используются ID из списка, который охватывает не все типы задач. Скрытые категории не запрашиваются. `app/composables/useIssues.ts:694 (deleteIssue) @ 6dc690f`, `src-tauri/src/lib.rs:4818 (purge_orphan_attachments) @ 6dc690f`.
- Ожидаемые поля — обязательное `custom_statuses` и необязательное `estimate`. `src-tauri/src/lib.rs:557 (BdStatusesResponse) @ 6dc690f`, `src-tauri/src/lib.rs:372 (BdRawIssue) @ 6dc690f`.

## Предыдущие исследования

В каталоге исследований нет предыдущего отчёта по этому вопросу. ADR проекта не найдены.

## Источники

| ID | Источник | URL | Дата | Проверено |
|---|---|---|---|---|
| [1] | Maxpceo, Tracker 2.5.2 | https://github.com/Maxpceo/beads-task-issue-tracker/tree/6dc690fab171ec5201adb491598b4905efe50660 | 2026-12-19 | 2026-12-19 |
| [2] | Gastown Hall, Beads 1.3.4 | https://github.com/gastownhall/beads/releases/tag/v1.3.4 | 2026-11-04 | 2026-12-19 |
| [3] | Gastown Hall, Beads 1.4.0 | https://github.com/gastownhall/beads/releases/tag/v1.4.0 | 2026-12-10 | 2026-12-19 |
