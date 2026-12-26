---
title: "Адаптировать таблицу при открытии карточки"
ticket: 12
status: done
baseline_revision: "6be6e1c3365aac18f30d1c13296e6ef3596e1445"
---

При доступных 632 px четыре колонки занимают 632 px. Проверены сохранённые ширины, узкое окно и стандартный набор.

[Визуальная приёмка полного окна Tauri](../ux-status-colors/full-window-after/index.html) на изолированной базе bd. Нативный ввод клавиатуры не автоматизирован. `pnpm test`: 678/678; `pnpm exec vue-tsc --noEmit` и `git diff --check`: без ошибок, код 0.
