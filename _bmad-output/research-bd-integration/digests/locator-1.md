**1. Версия CLI, хранилище, миграция, изменения**
- `src-tauri/src/lib.rs:1210 (get_cli_client_info) @ 6dc690f` — определение bd/br, версии, кеширование.
- `src-tauri/src/lib.rs:1355 (project_uses_dolt) @ 6dc690f` — версия, каталоги Dolt, metadata.json.
- `src-tauri/src/lib.rs:1999 (bd_check_needs_migration) @ 6dc690f` — необходимость миграции; `:2087 (bd_migrate_to_dolt)` — выполнение.
- `src-tauri/src/lib.rs:3286 (bd_check_changed) @ 6dc690f` — сравнение mtime; `:5455 (start_watching)` — файловые события.

**2. Загрузка задач**
- `src-tauri/src/lib.rs:3342 (bd_list) @ 6dc690f` — list либо export; `:1315 (should_use_export)` — выбор по клиенту и версии.
- `src-tauri/src/lib.rs:879 (parse_issues_tolerant) @ 6dc690f` — JSON; `:939 (parse_issues_jsonl_tolerant)` — JSONL.
- `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f` — преобразование BdRawIssue → Issue.
- `src-tauri/src/lib.rs:3509 (bd_show) @ 6dc690f` — объект, массив либо None; `:3477 (bd_ready)` — готовые задачи.
- `src-tauri/src/lib.rs:2871 (bd_poll_data) @ 6dc690f` — объединённая загрузка; `:2816 (compute_ready_from)` — локальный расчёт готовности.

**3. Изменения задач**
- `src-tauri/src/lib.rs:1447 (execute_bd) @ 6dc690f` — общий запуск CLI.
- `src-tauri/src/lib.rs:3555 (bd_create) @ 6dc690f` — создание; `:3623 (bd_update)` — редактирование, включая `--assignee`, повторный show.
- `src-tauri/src/lib.rs:3749 (bd_close) @ 6dc690f` — закрытие; `:3853 (bd_comments_add)` — комментарии.

**4. Классификация и счётчики**
- `src-tauri/src/lib.rs:639 (priority_to_string) @ 6dc690f` — p0–p4, резервный p3; `:653 (normalize_issue_type)` — неизвестный тип → task; `:662 (normalize_issue_status)` — пустой статус → open.
- `src-tauri/src/lib.rs:3500 (bd_statuses) @ 6dc690f` — статусы CLI; `:2788 (resolve_status_category)` — категории.
- `src-tauri/src/lib.rs:999 (apply_list_filters) @ 6dc690f` — локальные фильтры; `:3417 (bd_count)` — группировка и подсчёт.

**5. Связи и команды**
- `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f` — blocks, parent-child, прочие Relation.
- `src-tauri/src/lib.rs:3862 (bd_dep_add) @ 6dc690f` — управление зависимостями; `:3898 (bd_available_relation_types)` — типы связей.
- `src-tauri/src/lib.rs:3773 (bd_search) @ 6dc690f` — поиск; `:3796 (bd_label_add)` — метки; `:3812 (bd_delete)` — удаление.

**6. Контрактные тесты**
- `src-tauri/src/lib.rs:6001 (tests) @ 6dc690f` — выбор export, сохранность metadata, смешанный JSONL, фильтры, зависимости list/show, готовность, категории статусов, mtime.

**Не найдено:** `git grep 'claim\|actor'` — отдельных команд исполнителей в `src-tauri/src/lib.rs` @ 6dc690f.
