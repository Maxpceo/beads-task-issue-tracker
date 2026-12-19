---
title: 'Подтверждение сохранения задачи через bd'
type: bugfix
ticket: 1
created: '2026-12-19'
status: built
baseline_revision: 92d97e6320faeaada3e95eecb900b880fff7f60f
route: oneshot
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: true
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E01-REQ-01, E01-REQ-02, INV-1, INV-2, INV-3

**Problem:** При отказе bd редактор теряет ввод и объявляет об успехе, а причина из stdout пропадает.

**Approach:** В execute_bd извлечь причину из JSON stdout или stderr, иначе сообщить код. После пустого ответа update проверить запись нужной задачи через show. При отказе или null не перечитывать карточку из формы, сохранить ввод, показать причину с локализованным сообщением вместо успеха. После подтверждённого повтора показать сохранённое значение при открытии. Только изолированные данные, без смены флагов, хранилищ и состава правки.

</intent-contract>

## Implementation Notes

Oneshot: локальные проверки существующих результатов в Rust, useIssues и обработчике формы, без нового IPC-контракта; оценка до 100 строк.

В src-tauri/src/lib.rs общий разбор объекта/массива для update и show проверяет id. В app/composables/useIssues.ts сохраняем строку отказа Tauri и отмечаем только подтверждённые записи. app/pages/index.vue останавливает успешный сценарий при null, app/components/details/IssueForm.vue показывает причину у кнопок в обоих макетах с существующим переводом saveFailed. Добавлены проверки Cargo, tests/composables/useIssues.test.ts и CHANGELOG.md.

## Plan Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 4 findings — high 1, medium 2, low 1, false 0, maybe-false 0
- findings:
  - [medium] [patch] Старая запись с тем же id — при пустом ответе сверяем также переданный заголовок с show; тест отклоняет старый заголовок.
  - [high] [patch] Обновление selectedIssue при опросе могло стереть отклонённый ввод — форма игнорирует обновление той же задачи при ошибке.
  - [low] [patch] Поздний результат update — обработчик проверяет текущую задачу и режим редактора до показа результата.
  - [medium] [patch] Недостаточное покрытие повторного открытия и формы — Vitest теперь перечитывает через bdShow; отдельно выполнена проверка обработчика и формы в jsdom на двух языках.

## Verification

- `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`: JSON stdout, stderr, пустая ошибка, подтверждение и отсутствие записи.
- `pnpm test`, `pnpm exec vue-tsc --noEmit`: отказ, null, повтор, повторное открытие, ru/en; без регрессий.

## Auto Run Result

Status: built

Отказ не закрывает редактор. Файлы и изменения перечислены в Implementation Notes; этот план фиксирует проверку истории 1.1.

Quick (pi, только чтение): исправлено 4 (high 1, medium 2, low 1), отложено 0, отклонено 0. Повторное ревью рекомендовано: реальный опрос Tauri после отказа при внешней правке не воспроизводился в приложении.

После исправлений: pnpm test — 511/511, cargo test — 34/34, vue-tsc и cargo check — без ошибок; все коды 0. Отдельный запуск Vue/jsdom с подменой IPC и примитивов: IssueForm и handleSaveIssue, ru/en, отказ → обновление входных данных → null → исправление → повторное открытие, код 0. Проверка самих CLI 1.3.4 и 1.4.0 выполняется отдельно.
