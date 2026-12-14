# Дизайн

## Решения

1. **Запуск.** Workflow `.github/workflows/prod-storage-watch.yml` по расписанию раз в сутки и вручную. Для суточной проверки задержка расписания GitHub не важна.
2. **Подсчёт.** `aws s3api list-object-versions` с ключами `PROD_S3_*`, сумма размеров всех версий. Текущие объекты без версий тоже входят в этот список. Скрипт `scripts/storage-usage.sh` печатает только ГБ и проценты, ключи объектов не печатает.
3. **Лимит.** 50 ГБ записан в настройке workflow. Если лимит поменяют, меняется и эта настройка.
4. **Без спама.** Решение принимает `scripts/storage-watch.sh`: состояние «предупреждали» и дата последнего предупреждения хранятся в кэше Actions. Предупреждение не чаще раза в сутки по МСК. Если состояние потерялось, повторное предупреждение раз в сутки не страшно.
5. **Telegram.** Общий маленький скрипт отправки `scripts/telegram-alert.sh`, только `sendMessage`, секреты `TELEGRAM_ALERT_BOT_TOKEN`, `TELEGRAM_ALERT_CHAT_ID`.
6. Окружение `production` для этого workflow не нужно: только чтение. Но подтверждение на каждый запуск по расписанию мешало бы, поэтому секреты берутся из репозитория.

## Проверка

- Тест подсчёта на поддельном списке версий, тест порога 70%.
- `shellcheck`, `actionlint`.
- Первый запуск вручную, сверить цифру с `yc storage bucket stats`.

## Затронутые модули (Graphify)

Файлы: `scripts/storage-usage.sh` (новый), `scripts/storage-watch.sh` (новый), `scripts/telegram-alert.sh` (новый, общий для всех оповещений), `.github/workflows/prod-storage-watch.yml` (новый).

`python3 tools/graphify-impact.py scripts/storage-usage.sh scripts/telegram-alert.sh .github/workflows/prod-storage-watch.yml`:

- Все три файла новые, в графе кода связей нет. Workflow в граф кода не входят.
- Код приложения не меняется.

Итого затронуто модулей: 3 (`scripts/storage-usage.sh`, `scripts/telegram-alert.sh`, `prod-storage-watch.yml`)
