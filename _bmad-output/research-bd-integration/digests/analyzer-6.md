### 6. Как тесты проверяют соответствие контрактам bd?

**Ключевой факт:** desktop-тесты проверяют контракт на синтетических данных, моделирующих вывод CLI. Один набор задач проходит через парсеры `list` (JSON) и `export` (JSONL), затем через `transform_issue`. Проверяется сохранность статуса и нормализация `metadata`: объект, строка, отсутствующее поле и `null`.
`src-tauri/src/lib.rs:6040-6068 (issue_metadata_survives_list_and_export) @ 6dc690f`

- **Версии CLI:** `bd` 0.57 не использует export, версии 1 и 2 используют; неизвестный клиент отключает export.
  `src-tauri/src/lib.rs:6009-6033 (tests) @ 6dc690f`
- **Устойчивость парсинга:** из смешанного JSONL извлекаются три задачи; записи `memory`, повреждённый JSON и пустые строки пропускаются.
  `src-tauri/src/lib.rs:6086-6107 (test_parse_issues_jsonl_tolerant_mixed_input) @ 6dc690f`
- **Зависимости:** для форматов `list` и `show` проверяется исключение некорректных ID при сохранении валидных блокировок.
  `src-tauri/src/lib.rs:6318-6354 (tests) @ 6dc690f`
- **Готовность:** открытый блокировщик исключает зависимую задачу из ready.
  `src-tauri/src/lib.rs:6420-6431 (test_compute_ready_with_open_blocker) @ 6dc690f`
- **IPC:** подменённый `bdPollData` позволяет проверить отбрасывание устаревшего ответа после смены проекта.
  `tests/composables/useIssues.test.ts:237-261 (fetchPollData) @ 6dc690f`

**Не найдено:** `git grep 'Command::'` в модуле Rust-тестов `src-tauri/src/lib.rs` @ 6dc690f — прямой запуск реального CLI.
