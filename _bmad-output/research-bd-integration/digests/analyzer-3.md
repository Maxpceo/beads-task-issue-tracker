### 3. Изменение задач

В desktop-версии `useIssues` вызывает адаптер `bd-api`, который через Tauri `invoke` передаёт данные и каталог проекта Rust-командам, запускающим CLI.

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

**★ Ключевой факт:** назначение исполнителя реализовано полем `assignee` через `--assignee` при создании и редактировании. Отдельный `--claim` в проверенном desktop-пути не найден; тест описывает внешнюю команду.

`app/components/details/IssueForm.vue:173 (handleSubmit) @ 6dc690f`
`src-tauri/src/lib.rs:3571 (bd_create) @ 6dc690f`
`src-tauri/src/lib.rs:3650 (bd_update) @ 6dc690f`
`tests/composables/useChangeDetection.test.ts:211 (watcher) @ 6dc690f`
