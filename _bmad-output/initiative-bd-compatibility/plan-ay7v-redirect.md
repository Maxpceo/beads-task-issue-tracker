---
title: 'ay7v — открыть перенаправленный проект без переноса'
type: bugfix
ticket: ''
created: '2026-12-19'
status: built
baseline_revision: '095826db9f8ffad68fe9bf5e98d38c0c48b5282e'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: [docs/tauri.md]
warnings: []
deferred:
  - summary: >-
      Общая политика прав .beads при вызове CLI.
    evidence: |-
      execute_bd уже до правки вызывал ensure_beads_permissions (0700) для всех проектов; это не перенос хранилища.
    severity: medium
  - summary: >-
      Блокировки двух путей к одной базе.
    evidence: |-
      BD_PROJECT_LOCKS использует рабочий каталог, палитра может читать несколько проектов параллельно. Сбой на двух путях не воспроизведён; для подтверждения нужна отдельная проверка конкурентного доступа.
    severity: medium (unverified)
---

<intent-contract>

## Intent

**Problem:** Проверка допустимости переноса блокирует открытие проекта с .beads/redirect, а отсутствие локального Dolt допускает запуск sync перед чтением.

**Approach:** Доверить чтение перенаправленного проекта bd без диалога, init, doctor, миграции и sync для перенаправленной Dolt. Не разрешать перенос redirect или неизвестного хранилища. Не менять опрос и manifest.

</intent-contract>

## Implementation Notes

Oneshot: локальные проверки и регрессия в src-tauri/src/lib.rs, менее 100 строк, без изменения IPC.

- src-tauri/src/lib.rs: пропуск проверки переноса и обоих путей sync для файла redirect. Определение Dolt и запрет legacy_storage не менялись. CHANGELOG.md обновлён.
- Регрессия redirect_opens_without_migration на bd 1.3.4 до правки воспроизвела Cannot confirm legacy (101). Для проверки команд обёртка включается после создания тестовой базы.

## Plan Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 4 findings — high 0, medium 3, low 0, false 1, maybe-false 0
- findings:
  - [medium] [patch] useSyncStatus показывал успех при пропуске ручного sync. Для redirect команда возвращает отказ.
  - [medium] [patch] checkRefsAfterRead мог записать маркер и обработать старый JSONL. Проверка и перенос ссылок исключены для redirect.
  - [false] [reject] Условие isDoltMigrationError требует ошибки об отсутствующей БД, не возникает при успешном чтении корректного redirect. Прямой перенос запрещён и при ошибке.
  - [medium] [patch] set_cli_binary_path сохранял временный путь в настройках. Тест меняет CLI только в памяти.

Повторное ревью до коммита: проверить оставшиеся пути записи при открытии и результат ручного sync.

### 2026-12-19 — Review pass (follow-up)
- verdicts: 4 findings — high 0, medium 3, low 0, false 0, maybe-false 1
- findings:
  - [medium] [defer] Общая установка прав 0700 существовала до правки. Политика доступа не меняется в задаче о переносе.
  - [medium] [patch] Для ручного sync локализован отказ с явным указанием, что команда не запускалась. Общий контракт синхронизации не менялся.
  - [maybe-false] [defer] Разные ключи блокировки в палитре существовали ранее. Нужна проверка параллельного доступа для подтверждения последствий.
  - [medium] [patch] До init тест требует отсутствия BEADS_DB, BEADS_DIR и BEADS_PATH.

## Verification

- Изолированный HOME и временные базы bd 1.3.4 и 1.4.0: проверка миграции не просит диалог, Tracker получает созданную задачу, запрещённых команд нет, прямой перенос отклонён.
- cargo check и cargo test с --manifest-path src-tauri/Cargo.toml, pnpm test, pnpm exec vue-tsc --noEmit — код 0. WKWebView проверяет Максим.

## Auto Run Result

Status: built

- src-tauri/src/lib.rs — восстановлено чтение redirect через bd, запрещены перенос и sync, добавлен интеграционный тест. app/pages/index.vue и i18n/locales/{en,ru}.json — сообщение о недоступности ручной синхронизации. CHANGELOG.md — описание исправления. Этот файл — план и результаты.
- Quick: исправлено 3 medium, отклонено 1 (отсутствующая БД не является корректным redirect). Повторно: исправлено 2 medium, отложено 2 прежних вопроса о правах и блокировках. Высоких и низких правок нет, ещё один проход не рекомендован.
- После правок все команды выше завершились с кодом 0: 525 Vitest, 41 Rust (2 ignored), обе проверки типов. Отдельно cargo test --manifest-path src-tauri/Cargo.toml --lib redirect_opens_without_migration -- --ignored с BD_TEST_BINARY для каждой версии: по 1 успешно. Временные базы и отдельные HOME. WKWebView не запускался.
