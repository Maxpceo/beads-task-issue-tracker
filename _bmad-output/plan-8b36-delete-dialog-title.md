---
title: '8b36 — Название в подтверждении удаления'
type: bugfix
ticket: ''
created: '2026-12-14'
status: built
baseline_revision: '57b0dfc06fb612999eb45611f5364099bb897da4'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context: []
---
<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** При сбросе выбора загрузкой теряется известное название в подтверждении удаления.
**Approach:** Сохранить ID и название до загрузки только для показа. Проверить порядок: ответ, список, сохранённое название для совпадающего ID, сам ID. Не менять выбор и удаление.

</frozen-after-approval>

## Implementation Notes

Локальная правка handleDeleteIssue, тесты и CHANGELOG.md.
Названия отделены от проверки дочерних задач. До исправления 2 из 4 тестов падали, после — 4/4 и 498/498, типы без ошибок.

## Plan Change Log

## Review Triage Log
Самопроверка без агентов: замечаний нет. Сохранённое название не участвует в выборе цели.

## Verification

pnpm exec vitest run tests/composables/useIssueDialogs.test.ts, pnpm test, npx vue-tsc --noEmit — код 0.
