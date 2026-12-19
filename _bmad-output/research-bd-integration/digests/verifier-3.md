- ref=[5] **verified** — `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f`. Связи разделяются на блокировки, иерархию и прочие `Relation`. Дедупликация по `(ID, тип)` не учитывает направление: при совпадении `dependent` с заголовком заменяет `dependency`.

- ref=[6] **verified** — `src-tauri/src/lib.rs:6040 (issue_metadata_survives_list_and_export) @ 6dc690f`. Четыре синтетические задачи проходят через оба парсера и `transform_issue`. Проверяются сохранение статуса `review`, нормализация объекта и строки metadata, преобразование отсутствующего поля и `null` в `None`.

- ref=[8] **verified** — `src-tauri/src/lib.rs:6318 (test_transform_issue_drops_malformed_depends_on_id_from_blocked_by) @ 6dc690f`; `src-tauri/src/lib.rs:6340 (test_transform_issue_drops_malformed_show_id_from_blocked_by) @ 6dc690f`. Оба теста проверяют исключение некорректных ID и сохранение валидного блокировщика.

- ref=[11] **disputed** — `src-tauri/src/lib.rs:3515 (bd_show) @ 6dc690f`; `src-tauri/src/lib.rs:676 (transform_issue) @ 6dc690f`; `app/pages/index.vue:1284 (CommentSection) @ 6dc690f`. `bd_show` передаёт только ID, без явного запроса комментариев и входящих связей. Однако `transform_issue` обрабатывает оба поля при наличии. Карточка использует `selectedIssue.comments`, а пустой массив — только как запасное значение. Отсутствие этих данных в ответе CLI не доказано.
