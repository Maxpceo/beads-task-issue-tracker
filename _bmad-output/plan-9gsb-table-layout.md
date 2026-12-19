---
title: '9gsb — Плотность, эпики, закрепление'
type: feature
ticket: ''
created: '2026-12-14'
status: built
baseline_revision: '8fcd00aae89c6f30f90e199858b0436b22492847'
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
Плотность отображения таблицы, визуальное разделение эпиков, визуальный прогресс эпиков, закрепление ID и названия при горизонтальной прокрутке. Обязательное ревью и мерж.
## Boundaries & Constraints
Не менять данные, подсветку наведения или сохранённый порядок. Не добавлять другие функции.
## I/O & Edge-Case Matrix
|ID|Вход|Результат|
|---|---|---|
|1|Выбор плотности|Компактная, стандартная (по умолчанию), свободная. Настройки отдельно по проектам.|
|2|Группы эпиков|Видимый зазор, без лишних строк в навигации.|
|3|Эпик с дочерними|Счётчик и полоса прогресса, сохраняется прогресс свёрнутого эпика.|
|4|Закрепление и прокрутка|ID и название видны слева, ширины учитываются; остаётся место для других данных в узких окнах.|
</frozen-after-approval>
## Code Map
IssueTable.vue и ColumnConfig.vue в app/components/issues; useIssueTableLayout.ts хранит настройки по проекту и размеры.
## Tasks & Acceptance
- [x] app/composables/useIssueTableLayout.ts — настройки и смещения.
- [x] app/components/issues/{IssueTable,ColumnConfig}.vue — меню и поведение, локали i18n/locales.
- [x] tests/composables/useIssueTableLayout.test.ts — проверка настроек и закрепления. CHANGELOG.md.
## Implementation Notes
Закрепление — отдельный порядок отображения, а не изменение сохранённого порядка. Оставляем не менее 96 px для прокрутки. Прогресс привязан к типу или названию, при их отсутствии выводится в строке прогресса.
## Plan Change Log
## Review Triage Log
- Исправлено: координаты прокрутки и порог открепления во время drag; плотность при мультивыборе, прогресс в свёрнутых эпиках и со скрытыми колонками, подсказка о порядке.
- Проверены высота 50/58/70 px на одной строке с метками, зазоры, ArrowDown, прогресс 1/4 и 2/2, координаты ID и названия при прокрутке, ширина 440 и 900 px, мультивыбор, восстановление и сброс. Повторные проверки без блокирующих замечаний.
## Verification
pnpm test, pnpm exec vue-tsc --noEmit, pnpm build, тестовая страница, ревью.
508/508, типы и сборка успешны. Временная тестовая страница Nuxt, Chrome с имитацией API Tauri.
