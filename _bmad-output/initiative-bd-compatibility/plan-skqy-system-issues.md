---
title: 'skqy: системные записи вне статистики задач'
type: bugfix
ticket: ''
created: '2026-12-19'
status: built
baseline_revision: '7e0e69a18769071094fb27070f13289884660716'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: []
deferred:
  - summary: >-
      Стандартный лимит bd ready может отсечь задачи за первой порцией.
    evidence: |-
      bd_ready уже вызывал ready без --limit. Семантика Ready явно исключена из skqy.
    location: >-
      src-tauri/src/lib.rs:bd_ready
    severity: medium
---

<intent-contract>

## Intent

**Problem:** Форма предлагает создать gate, но опрос теряет его, а export теряет message. Системные записи искажают показатели задач.

**Approach:** Для bd от 1.3.4 читать list --all --limit=0 --include-gates --include-infra при открытии, опросе и ручном обновлении. Сохранить прежние ветки старых CLI и BR. Оставить message, molecule, gate, event в списке, карточке и фильтрах, сохранить исходный тип при редактировании, не предлагать их при создании. Не учитывать в Ready, KPI, диаграммах и сводках. Не менять обычные и пользовательские типы, правила Ready, статусы и manifest. Не запрашивать ephemeral.

</intent-contract>

## Implementation Notes

Oneshot: до 100 строк локальных изменений с тестами, существующие точки выбора команды и расчёта статистики.

В lib.rs проверка версии управляет флагами list и выбором export. В app/types/issue.ts один предикат для формы, статистики и боковых списков. На обеих временных базах обычный list показал 5 из 7, export с infra — 6 без message, расширенный list дважды показал 7. В ready есть event.

## Plan Change Log

После ревью размер превысил первоначальную оценку: сохранили поиск по комментариям при переходе с export на list.

## Review Triage Log

### 2026-12-19 — Review pass
- verdicts: 4 findings — high 0, medium 1, low 1, false 2, maybe-false 0
- findings:
  - [medium] [patch] Поиск по комментариям: на обеих версиях list по умолчанию возвращает только количество. Для ручной загрузки и палитры используем --include-comments с 1.4, на 1.3.4 при наличии комментариев дополняем только их по ID из export.
  - [false] [reject] Прогресс отдельного эпика отражает его дочерние записи, не общую статистику задач. childCount также управляет раскрытием иерархии.
  - [low] [patch] В bd_count исключены системные типы из разбивок по типу и приоритету. Потребитель проверки изменений использует только count и last_updated по всему списку.
  - [false] [reject] Нажатие KPI применяет обычный фильтр статусов, а не новый режим скрытия системных строк. Число на KPI учитывает только задачи, фильтр сохраняет доступ к записям.

### 2026-12-19 — Review pass (повторный)
- verdicts: 5 findings — high 0, medium 3, low 2, false 0, maybe-false 0
- findings:
  - [medium] [patch] useIssues теперь принимает тексты комментариев при совпадающих ID и updatedAt после опроса; добавлен тест.
  - [medium] [patch] Ошибка получения комментариев из export в 1.3.4 передаётся вызывающему коду, как раньше.
  - [low] [patch] Аргумент приоритета списка приводится к нижнему регистру, чтобы P0 не превращался в P3.
  - [medium] [defer] Лимит ready предшествует исправлению и явно исключён из объёма.
  - [low] [reject] 100 строк — оценка маршрута, не критерий приёмки. Причина превышения отмечена выше.

## Verification

- Временные базы bd 1.3.4 и 1.4.0: сравнить list, export и ready на семи записях, проверить повторное чтение.
- Отдельный HOME: pnpm test, pnpm exec vue-tsc --noEmit, cargo check и cargo test с --manifest-path src-tauri/Cargo.toml. Ожидается код 0.
- WKWebView проверяет Максим отдельно.

## Auto Run Result

Status: built

Системные записи видны и редактируются, но не предлагаются при создании и не учитываются в общей статистике.
- src-tauri/src/lib.rs — выбор команды, комментарии для поиска, разбивки и тесты совместимости.
- app/types/issue.ts, app/composables/useIssueTypes.ts, app/components/details/IssueForm.vue — разделение вариантов создания и полного каталога.
- app/utils/issue-helpers.ts, app/composables/useDashboard.ts, app/pages/index.vue — KPI, диаграммы и боковые списки.
- app/composables/useIssues.ts — обновление комментариев при ручном чтении.
- tests/composables/{useDashboard,useIssueTypes,useIssues}.test.ts и tests/utils/dashboard-stats.test.ts — регрессии.
- README.md, CHANGELOG.md и план — контракт и результаты.

Два прохода Quick: исправлено high 0, medium 3, low 2; отложен лимит Ready. Отклонены переопределение прогресса эпика, скрытие строк в фильтрах и замечание к оценке размера (обоснования выше). Повторный проход завершён, ещё один не рекомендован.
Код 0: лаборатория bd обеих версий, pnpm test (529), pnpm exec vue-tsc --noEmit, cargo check, cargo test (42 пройдено, 2 ignored). WKWebView не запускался. На 1.3.4 для текста комментариев при ручном чтении требуется дополнительный export.
