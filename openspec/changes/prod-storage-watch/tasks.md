# Tasks

## 1. Проверка места

- [ ] 1.1 `scripts/storage-usage.sh`: сумма размеров всех версий, ГБ и процент, без печати ключей
- [ ] 1.2 Workflow раз в сутки и вручную, предупреждение при больше 70%, без повторов
- [ ] 1.3 `scripts/telegram-alert.sh`: отправка только через `sendMessage`

## 2. Проверка

- [ ] 2.1 Тесты подсчёта и порога, `shellcheck`, `actionlint`
- [ ] 2.2 Обновить доску SDD (`node tools/sdd-board.mjs`)
