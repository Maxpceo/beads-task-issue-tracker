### 1. CLI, хранилище, миграция, изменения БД

- **Версия CLI.** Tauri запускает `--version` из временного каталога, определяет клиент `bd`/`br`, разбирает версию и кеширует результат. Ошибка запуска или разбора даёт `None`. `src-tauri/src/lib.rs:1210-1260 (get_cli_client_info) @ 6dc690f`.
- **Ключевой факт: версия CLI не определяет фактическое хранилище проекта.** Для `br` и `bd < 0.50` Dolt исключён. Иначе проверяются `.dolt/`, `embeddeddolt/` либо сочетание `backend: dolt` в `metadata.json` и `dolt/<name>/.dolt/`. `src-tauri/src/lib.rs:1355-1389 (project_uses_dolt) @ 6dc690f`.
- **Необходимость миграции.** Только для `bd ≥ 0.50`, если Dolt ещё не обнаружен, но существует незавершённый `dolt/`, непустой JSONL или `beads.db`. Пустой проект миграции не требует. `src-tauri/src/lib.rs:1999-2073 (bd_check_needs_migration) @ 6dc690f`.
- **Выполнение.** Проверяются каталог и версия, удаляется незавершённый `dolt/`, запускается `bd migrate --to-dolt --yes`. При неудаче — `init` и импорт JSONL; без данных — только `init`. `src-tauri/src/lib.rs:2087-2418 (bd_migrate_to_dolt) @ 6dc690f`.
- **Изменения БД.** Опрос сравнивает mtime с кешем проекта; первая проверка и отсутствие БД тоже возвращают `true`. `src-tauri/src/lib.rs:3286-3324 (bd_check_changed) @ 6dc690f`.
- **Файловые события.** Наблюдатель объединяет события, для Dolt работает рекурсивно. Фронтенд принимает `beads-changed`. `src-tauri/src/lib.rs:5455-5599 (start_watching) @ 6dc690f`; `app/composables/useChangeDetection.ts:135-145 (start) @ 6dc690f`.
