---
title: 'd4kk — Закрытие настроек колонок'
type: bugfix
ticket: ''
created: '2026-12-14'
status: built
baseline_revision: 'a452721f5a5a23164a87bb4338049f890178b825'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick]
review_loop_iteration: 0
context: []
---
<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">
## Intent
Настройки колонок открываются и закрываются по кнопке, остаются открытыми внутри, закрываются кликом снаружи и по Esc. Провести ревью и влить в main.
</frozen-after-approval>
## Implementation Notes
Причина — contains вызван у компонента Button вместо DOM-элемента.
## Plan Change Log
## Review Triage Log
Исправлены TS2339, перехват фокуса вне панели, добавлены тесты DOM. Повторное ревью без блокирующих замечаний.
## Verification
В браузере проверить все пять действий и ошибки, pnpm test, vue-tsc, pnpm build.
До правки обе ошибки воспроизведены. После: 5 сценариев и внешний клик по сортировке в браузере успешны, 510 тестов, типы и сборка пройдены.
