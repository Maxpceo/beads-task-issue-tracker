### 2. Загрузка задач и полей — Desktop

- **Вход:** `fetchIssues` запрашивает все задачи через `bdList({ includeAll: true })`. Tauri передаёт запрос Rust-команде `bd_list`.
  `app/composables/useIssues.ts:200 (fetchIssues) @ 6dc690f`
  `app/utils/bd-api.ts:425 (bdList) @ 6dc690f`

- **Ключевой факт:** для `bd ≥ 1.0` и `br` предусмотрен `export` ради полноты полей, фильтрация локальная. Однако при отсутствии поддержки `--all` раньше срабатывает ветка двух вызовов `list`.
  `src-tauri/src/lib.rs:1315 (should_use_export) @ 6dc690f`
  `src-tauri/src/lib.rs:3342-3413 (bd_list) @ 6dc690f`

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
  `src-tauri/src/lib.rs:2954-2993 (bd_poll_data) @ 6dc690f`
