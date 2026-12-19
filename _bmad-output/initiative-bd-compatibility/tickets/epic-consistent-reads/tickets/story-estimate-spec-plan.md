---
title: 'Сохранять оценку времени и идентификатор спецификации'
type: bugfix
ticket: 2
created: '2026-12-19'
status: built
baseline_revision: 'eaf5ad28e5534dafb7d9abad4fe6ab91361c1e0f'
route: oneshot
route_source: pinned
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ["_bmad-output/initiative-bd-compatibility/architecture.md","_bmad-output/test-artifacts/test-design/test-design-bd-compatibility.md","_bmad-output/research-bd-integration/audit.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-03, E02-REQ-04, INV-1, INV-2, INV-3

**Problem:** Tracker не читает `estimated_minutes` из bd 1.3.4 и 1.4.0, а при создании не передаёт `specId` из формы. Пользователь не видит сохранённую оценку и теряет ссылку на спецификацию.

**Approach:** Читать минуты из `estimated_minutes` или прежнего `estimate` в list, export и show. Не подменять отсутствие нулём. Учитывать изменение и явную очистку после повторного чтения. Передавать непустой `specId` в `bd create --spec-id`, не добавлять флаг при пустом вводе. При повторном открытии и после правки только заголовка карточка должна совпадать с `bd show` по обоим полям. Сохранить JSONL и Dolt без новых флагов.

</frozen-after-approval>

## Implementation Notes

Oneshot по поручению: два шага в существующем адаптере чтения и пути создания. Только временные проекты и отдельный HOME для каждой версии.

- `src-tauri/src/lib.rs`: alias `estimated_minutes` в `BdRawIssue` сохраняет прежний `estimate` и `Option<i32>`. Тест `estimate_minutes_survive_list_export_and_show` до исправления получил `None` вместо `Some(45)` (код 101), после прошёл (код 0).
- `app/pages/index.vue`: `handleSaveIssue` передаёт `specId` из формы в `createIssue`; `bd_create` уже не отправляет пустой идентификатор. В `CHANGELOG.md` добавлена запись об обоих полях.

## Plan Change Log

## Review Triage Log

Независимое quick-ревью: замечаний нет, исправлений и отложенных задач нет.

## Verification

- После ревью `cargo check --manifest-path src-tauri/Cargo.toml` и `cargo test --manifest-path src-tauri/Cargo.toml` — коды 0, 44 прошли, 3 изолированных теста пропущены по умолчанию.
- После ревью `pnpm test` — 535/535, `pnpm exec vue-tsc --noEmit`, `git diff --check` — коды 0. До ревью `pnpm build` — код 0.
- bd 1.3.4 и 1.4.0, отдельные Embedded Dolt: `create --estimate 45`, `update --estimate 60`, `update --estimate 0` → list, export и show после каждого шага вернули 45 → 60 → 0 (явная очистка), код 0. Для проверки выбраны временные каталоги пользователя: bd отклонил `/tmp` как небезопасный путь.
- Tauri MCP, `cargo build --manifest-path src-tauri/Cargo.toml --features dev-mcp`: из-за ошибки `currentRenderingInstance.ce` в Nuxt dev проверена временная копия `pnpm build` с подключённым MCP. Через форму созданы `lab-0jy` (1.3.4) и `lab-fj9` (1.4.0). После перезагрузки и повторного открытия до и после правки заголовка в карточке `45m` и `SPEC-LAB`, как в `bd show --json`. Журнал аргументов подтвердил `--estimate 45 --spec-id SPEC-LAB`, при переименовании только `--title`, для пустых полей при создании оба флага отсутствуют. Коды 0.
