---
title: "Сбрасывать прокрутку при смене задачи"
ticket: 5
status: done
baseline_revision: "6be6e1c3365aac18f30d1c13296e6ef3596e1445"
---

Проверены 150 → 150 → 0 и 341 → 341 → 0 с вложениями при обновлении и смене задачи.

[Визуальная приёмка полного окна Tauri](../ux-status-colors/full-window-after/index.html) на изолированной базе bd. Нативный ввод клавиатуры не автоматизирован. `pnpm test`: 678/678; `pnpm exec vue-tsc --noEmit` и `git diff --check`: без ошибок, код 0.
