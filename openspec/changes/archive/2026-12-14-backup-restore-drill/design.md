# Дизайн

## Решения

1. **Запуск.** Workflow `.github/workflows/backup-restore-drill.yml`: расписание раз в месяц и ручной запуск.
2. **Только чтение.** Используются только `aws s3 ls` и `aws s3 cp` из бакета на машину. Для надёжной защиты предлагаем отдельный ключ только на чтение `PROD_S3_READONLY_*`; если его нет, используются существующие `PROD_S3_*`, а запрет записи проверяется тестом, который ищет в workflow команды записи.
3. **Выбор копии.** Самая новая папка по имени `_backups/<8 цифр>T<6 цифр>Z-*`, как в `scripts/prune-backups.sh`. `materials-latest` и одиночные файлы не берутся.
4. **Запуск API.** Код API берётся из метки, которая сейчас на проде (`/cabinet/version.json`). Запуск `node apps/api/server.mjs` с `PLATFORM_FILE` на скачанном `platform-v2.json`, без `PARTNERS_BUCKET`, свой `JWT_SECRET` только для проверки.
5. **Вход.** Пароли в копии хранятся хешами, настоящие пароли неизвестны. Поэтому проверка добавляет в локальную копию временного пользователя с известным паролем и входит им. Локальная копия потом удаляется.
6. **Проверки.** `/health`, вход, `/auth/me`, список проектов отвечает 200 и данные читаются; число пользователей, организаций и проектов больше нуля.
7. **Отчёт.** `scripts/telegram-alert.sh` из `prod-storage-watch`, только `sendMessage`.

## Зависимости

- Общий скрипт отправки в Telegram появляется в `prod-storage-watch`. Если это изменение делают раньше, скрипт добавляется здесь.

## Проверка

- Прогон workflow вручную на настоящей копии (только чтение), сверка отчёта.
- Тест выбора последней копии на поддельном списке.
- Тест, что в workflow нет команд записи в бакет (`s3 sync` в бакет, `s3 cp` в бакет, `rm`, `delete-object`).
- `actionlint`.

## Затронутые модули (Graphify)

Планируемые файлы: `scripts/backup-restore-drill.sh` (новый), `.github/workflows/backup-restore-drill.yml` (новый), `scripts/telegram-alert.sh` (общий).

`python3 tools/graphify-impact.py scripts/backup-restore-drill.sh .github/workflows/backup-restore-drill.yml apps/api/server.mjs`:

- `scripts/backup-restore-drill.sh`: новый, связей нет.
- `.github/workflows/backup-restore-drill.yml`: новый, в граф кода не входит.
- `apps/api/server.mjs`: запускается на локальной копии без изменений; зависит от `apps/api/objectStore.js`.

Итого затронуто модулей: 3 (`scripts/backup-restore-drill.sh`, `backup-restore-drill.yml`, `apps/api/server.mjs`)
