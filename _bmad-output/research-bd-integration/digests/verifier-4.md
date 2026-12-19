- ref=[2] **disputed** — При `include_all` без поддержки `--all` выполняются два `list`, результаты объединяются и возвращаются досрочно. До `export` выполнение не доходит. `src-tauri/src/lib.rs:3351–3368,3396–3398 (bd_list) @ 6dc690f`

- ref=[11] **disputed** — `show` получает ID, автоматически добавляются `--json` и при поддержке `--no-daemon`. Отсутствие массива комментариев даёт `[]`, но отсутствие текста отдельного комментария даёт пустую строку, а не пустой список. `src-tauri/src/lib.rs:3515 (bd_show),1464–1467 (execute_bd),788–796 (transform_issue) @ 6dc690f; app/pages/index.vue:1284 (CommentSection) @ 6dc690f`

- ref=[13] **verified** — После удаления асинхронно запускается очистка без ожидания результата. Папки сверяются с ID из `list --all --limit=0` без `--include-gates`; несовпадающие удаляются. `app/composables/useIssues.ts:714–717 (deleteIssue) @ 6dc690f; src-tauri/src/lib.rs:4853–4882 (purge_orphan_attachments) @ 6dc690f`

- ref=[14] **verified** — `custom_statuses` обязателен при десериализации; оценка — необязательное поле `estimate` без алиаса `estimated_minutes`. `src-tauri/src/lib.rs:559 (BdStatusesResponse),392 (BdRawIssue) @ 6dc690f`

- ref=[15] **verified** — После проверки текущего бэкенда и версии CLI существующий `dolt/` рекурсивно удаляется до запуска `migrate --to-dolt --yes`. `src-tauri/src/lib.rs:2105–2142 (bd_migrate_to_dolt) @ 6dc690f`

- ref=[16] **verified** — Если ID блокировщика отсутствует в таблице статусов, подставляется `closed`. Расчёт используется при опросе. `src-tauri/src/lib.rs:2851–2855 (compute_ready_from),2972 (bd_poll_data) @ 6dc690f`
