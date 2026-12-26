---
title: "Восстановить иконки и визуальную иерархию по шести макетам Tracker"
ticket: 3
status: done
baseline_revision: "cf73d7219e5e74a0da307638ebd7ecbf961b3916"
---

## Verification & AC Proof

| Проверка | Реализация | Метод | Итог |
|---|---|---|---|
| Сроки и сводка | IssueDates.vue:27, DateSummary.vue:13, DashboardContent.vue:102 | Tauri MCP, DateSummary.test.ts | Иконки срока, просрочки, возврата и Merge Slot различимы |
| Gate, история и метаданные | IssueGates.vue:70, IssueHistory.vue:79, MetadataSummary.vue | Tauri MCP, GateSummary.test.ts | Пиктограммы и заголовки Gate, смена исполнителя, метки и продление; подсветка совпадений сохранена |
| Темы и фокус | Компоненты из app/components на изолированном стенде Nuxt в WKWebView | Tauri MCP, снимки окна macOS: [до](../ux-status-colors/tauri-before.png), [после](../ux-status-colors/tauri-after.png), [узкие панели](../ux-status-colors/tauri-light.png) | Тёмная и светлая темы, ширина стенда 1400 и 980 px, видимый фокус. Не полный экран продукта. |
| Клавиатура | DashboardContent.vue:102 | Отдельный браузерный тест тех же компонентов | Enter и Space активировали кнопку, Tab перевёл фокус. Нативный ввод WKWebView не подтверждён: macOS не разрешила синтетические клавиши. |
| Регрессии | Итог двух этапов | pnpm test; pnpm exec vue-tsc --noEmit | 666 из 666, 53 файла; оба кода 0 |

## Review

Общее независимое ревью medium по двум этапам. Исправлены три замечания: порядок и счётчик Gate, контраст нулевых KPI в Neon, читаемость служебной строки Gate. После исправлений повторены тесты и проверка стенда. Рабочие данные не использовались.
