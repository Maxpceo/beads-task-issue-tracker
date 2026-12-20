---
id: 1
type: story
title: "Оставить bd единственным CLI и безопасно отключить br"
context: ["AGENTS.md", "docs/tauri.md", "docs/attachments.md"]
after: []
refined: true
hitl: false
risk: high
---

# Оставить bd единственным CLI и безопасно отключить br

## Description

Tracker больше не выбирает br автоматически и не предлагает его вместо bd. Пользователь с сохранённым выбором br получает предупреждение до обращения к проекту. Beads: `beads-task-issue-tracker-zhnl`.

## Requirements

- **REQ-01:** WHEN Tracker starts with a valid bd configuration, Tracker shall use only bd for project operations.
- **REQ-02:** IF the saved client is br, THEN Tracker shall warn the user before opening the project.
- **REQ-03:** IF the saved client is br, THEN Tracker shall block project access until the user explicitly selects bd.
- **REQ-04:** IF bd is unavailable, THEN Tracker shall report the missing CLI instead of falling back to br.
- **REQ-05:** Tracker shall offer no br option in settings.
- **REQ-06:** Tracker shall check CLI updates only for bd.
- **REQ-07:** Tracker shall not migrate existing project data automatically.

## Invariants & Boundaries

Не удалять установленный br, базы и файлы вложений. Не менять форматы хранения ради удаления клиента. Сохранить поиск, редактирование и обновление через bd. Не переписывать принятые планы и историю изменений.

## Verification

- На изолированных профилях с bd, с обоими CLI и без bd проверить запуск и журнал команд. br не запускается. Прежний выбор br: видимое предупреждение, нет обращений к базе до подтверждения. Проверить обе локали.
- Сверить список, поиск, Ready, правку, связи и вложения с целевым bd. Проверить отсутствие варианта br в настройках, запросах обновлений и действующей инструкции по установке.
- Удалить только специфичные для br ветки и тесты. Проверить Vitest, vue-tsc, cargo check, cargo test и Tauri MCP на временных данных.

## References

- Политика — [AGENTS.md](../../AGENTS.md), «Код приложения».
- Совместимость — [docs/tauri.md](../../docs/tauri.md), «bd Version Compatibility».

## Notes

- Decision: 21.12.2026 YEKT. Максим согласовал удаление поддержки br с предупреждением вместо автоматического перехода. Отдельная история после q5oo, не расширение принятого эпика.
