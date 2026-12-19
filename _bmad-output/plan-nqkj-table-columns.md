---
title: 'nqkj — Настройка таблицы задач'
type: feature
ticket: ''
created: '2026-12-14'
status: built
baseline_revision: '0144e0cf83315edaefb7779896dfc5f72c3e99fb'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick]
review_loop_iteration: 0
context: []
---
<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">
## Intent
Настройка ширины всех колонок, автоподбор, компактные даты, выбор числа строк. Довести до мержа с обязательным ревью.
## Boundaries & Constraints
Не менять данные, сортировку, группировку или прежние настройки видимости и порядка. Сохранять по проектам.
## I/O & Edge-Case Matrix
|ID|Вход|Результат|
|---|---|---|
|1|Перетаскивание края, клавиатура|Ширина меняется сразу, не меньше минимума; после перезапуска и смены проекта сохранена. Сброс доступен в меню.|
|2|Двойной клик|Подбор по заголовку и видимому содержимому, сортировка не меняется.|
|3|Сегодня, вчера, другая дата|Компактная локализованная дата и время, при наведении полная дата.|
|4|Настройка названий|Одна, две (по умолчанию) или все строки для задач и эпиков.|
</frozen-after-approval>
## Code Map
app/components/issues/IssueTable.vue — шапка и четыре варианта строк. ColumnConfig.vue — настройки. useProjectStorage — хранение и переключение. 
## Tasks & Acceptance
- [x] app/composables/useIssueTableLayout.ts, app/components/issues/IssueTable.vue — ширины, измерение, доступные разделители, перенос и даты.
- [x] app/components/issues/ColumnConfig.vue, i18n/locales/{ru,en}.json — управление, локализация.
- [x] app/utils/date-format.ts, tests/ — календарные даты, проверка поведения.
- [x] CHANGELOG.md — описание на английском.
## Implementation Notes
Ширины и лимит строк в отдельных проектных ключах. Автоподбор измеряет копии отрисованных ячеек, исключая объединённые строки.
## Plan Change Log
## Review Triage Log
- Исправлено: прокрутка при перетаскивании, диапазон автоподбора, клавиатура, защита от null, озвучивание даты и срок жизни форматтеров. Повторное ревью исправлений без блокирующих замечаний.
- Пробелы проверки: добавлены тест широкой таблицы и браузерные проверки 11 колонок, переноса, сортировки, полной даты и хранения. Ширина справа меняет общую ширину намеренно, иначе граница не двигалась бы. Служебный флажок не колонка данных. Многовкладочная запись не относится к текущему окну приложения.
## Verification
pnpm test, pnpm exec vue-tsc --noEmit, pnpm build, проверка в браузере и ревью diff.
504/504, типы и сборка успешны. Тестовая страница Nuxt, Chrome с имитацией API Tauri, в том числе масштаб 125%.
