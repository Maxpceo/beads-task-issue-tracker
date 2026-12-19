**ref=[3] status=verified kind=code** — Назначение через `assignee` → `--assignee` подтверждено для создания и редактирования. В проверенном desktop-коде `--claim` не найден; тест упоминает внешнюю команду.

- `app/components/details/IssueForm.vue:173 (handleSubmit) @ 6dc690f`
- `src-tauri/src/lib.rs:3571 (bd_create) @ 6dc690f`
- `src-tauri/src/lib.rs:3650 (bd_update) @ 6dc690f`
- `tests/composables/useChangeDetection.test.ts:211 (external trigger 2s after local write) @ 6dc690f`

**ref=[4] status=verified kind=code** — Оба механизма подтверждены. UI классифицирует задачи в порядке блокировка → ревью → категории статусов. Rust независимо получает задачи через `bd list`, считает общее количество и группирует по известным типам и приоритетам.

- `app/utils/issue-helpers.ts:612 (computeStatsFromIssues) @ 6dc690f`
- `src-tauri/src/lib.rs:3417 (bd_count) @ 6dc690f`

**ref=[9] status=verified kind=code** — `updateIssue` перехватывает ошибку и возвращает `null`. Обработчик сохранения не проверяет результат и после `fetchIssue` показывает уведомление об успехе. Имя обработчика исправлено.

- `app/composables/useIssues.ts:634 (updateIssue) @ 6dc690f`
- `app/pages/index.vue:804 (handleSaveIssue) @ 6dc690f`

**ref=[12] status=verified kind=code** — Форма передаёт тип и пустые рабочие заметки. `decision` нормализуется в `task` при чтении, а не непосредственно при обновлении. `bd_update` передаёт полученный тип без преобразования и добавляет `--notes` даже для пустой строки.

- `app/components/details/IssueForm.vue:167 (handleSubmit) @ 6dc690f`
- `src-tauri/src/lib.rs:653 (normalize_issue_type) @ 6dc690f`
- `src-tauri/src/lib.rs:3638 (bd_update) @ 6dc690f`
- `src-tauri/src/lib.rs:3674 (bd_update) @ 6dc690f`
