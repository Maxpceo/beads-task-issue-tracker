---
title: "Свернуть пустой Gate до одной строки"
ticket: 6
status: done
baseline_revision: "6be6e1c3365aac18f30d1c13296e6ef3596e1445"
---

Пустой Gate занимает 28 px вместо 156 px, меню открывается и сохраняет проверку проекта.

[Визуальная приёмка полного окна Tauri](../ux-status-colors/full-window-after/index.html) на изолированной базе bd. Нативный ввод клавиатуры не автоматизирован. `pnpm test`: 678/678; `pnpm exec vue-tsc --noEmit` и `git diff --check`: без ошибок, код 0.
