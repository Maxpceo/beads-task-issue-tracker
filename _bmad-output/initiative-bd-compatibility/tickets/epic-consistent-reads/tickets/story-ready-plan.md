---
title: 'Согласовать «Готово к работе» с bd ready'
type: bugfix
ticket: 4
created: '2026-12-19'
status: built
baseline_revision: 'fb19f22f5ad0047e8ab6dfe5db95a742612ff3d6'
route: oneshot
route_source: pinned
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-07, E02-REQ-08, INV-1, INV-2, INV-3

**Problem:** Локальный расчёт готовности при опросе не учитывает проектные статусы и открытый gate, прямой вызов ограничен лимитом, KPI Ready считает открытые задачи. Отказ чтения не должен выглядеть как отсутствие работы.

**Approach:** Брать полный набор ID из `bd ready --limit=0` в bd 1.3.4 и 1.4.0 при загрузке, обновлении и опросе. Согласовать секцию, счётчик и выборку по нажатию Ready с учётом одинаковых постоянных исключений и системных записей. Не подменять готовность категориями, не сохранять выбор Ready в настройках, сохранить поиск, обычные фильтры, переключение проектов, JSONL и Dolt. Показывать ошибку вместо нуля. Не менять механизм обнаружения изменений из истории 2.5.

</frozen-after-approval>

## Implementation Notes

Oneshot: одна цель, два шага в существующем адаптере и дашборде. Согласовано с оркестратором: надпись Ready означает готовность и на KPI, а не только в боковой секции.

- `src-tauri/src/lib.rs`: общий `read_ready`, без локальной эвристики и её фоновой сверки. Для bd 1.3.4+ снят лимит, старые клиенты сохраняют прежние аргументы. Ответ разбирается целиком; при отказе список остаётся доступен, `readyIssues: null` и причина не кешируются. Старые снимки с локальным расчётом не используются.
- Граница 2.5: воспроизведено на 1.3.4 в Embedded Dolt без наблюдателя. Сразу после `gate resolve` прямой запрос вернул 6, повторный опрос с заполненным `POLL_MEMO` — 5. В 2.4 тест имитирует сброс кеша при `emit_beads_changed`. В 2.5 повторить без ручной инвалидации; результат передан в комментарии `q5oo.5.1`.
- `useDashboard`, `useIssues`, `useIssueDialogs`, `index.vue`: общий снимок Ready для диалогов и страницы, постоянные исключения и системные типы применяются одинаково. Выбор по KPI использует результат CLI вместо группы активных статусов, без добавления родительского эпика вне выборки. Поиск по-прежнему глобальный. `DashboardContent` и `KpiCard` показывают прочерк и пояснение при отказе. Обновлены адаптеры IPC и веб-запроса, en/ru, README и CHANGELOG.

## Plan Change Log

## Review Triage Log

Quick: 1 high, 3 medium. Все четыре подтверждены и исправлены, отложенных замечаний нет.

- medium → patch. `index.vue`: `setStatusFilter([])` приводил к сохранению пустого выбора в `useProjectStorage`. Теперь Ready включает только временную выборку, не меняет статусы проекта.
- high → patch, E02-REQ-07. `useIssueDialogs.ts`: при изменении блокировок обновлялась карточка, а собственное событие могло подавляться. После подтверждённого добавления и удаления зависимости вызывается `fetchStats()`, отказ не даёт ложного уведомления об успехе.
- medium → patch. `useIssues.ts`: поиск `br` заменяет список без записи в `filters.search`. При получении результатов выходим из Ready; нажатие KPI во время поиска `br` не скрывает результаты.
- medium → patch. `useIssues.ts`, `issue-helpers.ts`: из-за передачи только готовых задач прогресс эпика был 0/1 вместо 1/2. Для подсчёта детей снова передаётся полный список, отключено только восстановление отсутствующего родителя в Ready.

## Verification

- `cargo check --manifest-path src-tauri/Cargo.toml` и `cargo test --manifest-path src-tauri/Cargo.toml`: коды 0, 34 прошли, 4 изолированных по умолчанию пропущены. Вместо тестов удалённой эвристики проверены аргументы и реальное сравнение ID.
- `pnpm exec vitest run tests/composables/useIssues.test.ts tests/composables/useIssueDialogs.test.ts`: три новых теста до исправления упали (1), после — 35/35 (0). Поиск `br` проверен с имитацией ответа `bdSearch`, клиент `br` не установлен.
- После ревью `pnpm test`: 547/547, `pnpm exec vue-tsc --noEmit`, `pnpm build`, `git diff --check`: коды 0.
- `bd_ready_and_poll_match_cli_ids --ignored` (временные HOME, Embedded Dolt 1.3.4 и 1.4.0): до исправления на 1.3.4 опрос вернул 8 вместо 5 (101). После исправления на обеих версиях прямой вызов и опрос с инвалидацией совпали с ID `bd ready --limit=0 --json`: 5 без `review:wip`, `acceptance:wip` и задачи за gate → 6 после `gate resolve` → 101 при стандартном лимите 100. Проверен отказ команды, код теста 0.
- `cargo build --manifest-path src-tauri/Cargo.toml --features dev-mcp` и `bash /Users/maksimposudevskiy/q5oo-ready.bswqnR/ui.sh` с аргументами `1.3.4` и `1.4.0`, отдельные HOME, WKWebView с Tauri MCP и временным devUrl: коды 0. В каждой версии ID секции и таблицы по клику Ready совпали с CLI после исключения `gt:slot`, KPI показал 5 при загрузке и ручном обновлении. Без смены фильтров наблюдатель отразил `gate resolve` (6) и внешний перевод в review (5). При отказе только `ready` видна причина и прочерк, после восстановления — снова 5. В пустом проекте 0 без предупреждения, при возврате прежний фильтр Ready не активен.
- После ревью повторены `bash /Users/maksimposudevskiy/q5oo-ready.bswqnR/run.sh` и оба прогона `ui.sh` (коды 0). В WKWebView отдельно проверено, что нажатие Ready не меняет сохранённые фильтры, а после перезагрузки и возврата в проект восстановлен In Progress.
