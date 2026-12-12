# Tasks

## 1. Выкладка

- [x] 1.1 Копия данных остаётся в папке выкладки, материалы идут в `_backups/materials-latest/` инкрементально
- [x] 1.2 Чистка старых копий последним шагом выкладки, сбой чистки не ломает выкладку

## 2. Чистка

- [x] 2.1 `scripts/prune-backups.sh`: две новейшие папки остаются, остальные удаляются вместе с версиями и маркерами, пачки по 1000, режим пробы
- [x] 2.2 Workflow «Prune prod backups» (ручной, подтверждение, проба)
- [x] 2.3 Тест выбора папок и боевого прогона на поддельном aws

## 3. Проверка

- [x] 3.1 `shellcheck`, `actionlint`, разбор YAML, `node --test scripts/*.test.mjs`
- [x] 3.2 Обновить доску SDD (`node tools/sdd-board.mjs`)
- [ ] 3.3 Проверки на сервере зелёные

## Workflow follow-up

- После слияния: запустить «Prune prod backups» с `dry_run=true`, показать Павлу цифры, потом с `dry_run=false` (по «да»).
- После слияния: `openspec archive prod-backup-slim`
