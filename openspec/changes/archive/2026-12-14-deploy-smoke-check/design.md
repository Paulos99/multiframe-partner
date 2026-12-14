# Дизайн

## Решения

1. **Запуск.** Отдельный workflow `.github/workflows/prod-smoke.yml` по событию `workflow_run` после завершения «Deploy production» с успехом, плюс ручной запуск. Сам `deploy-prod.yml` не меняется, чтобы не трогать выкладку и её откат.
2. **Тест.** Новый файл в `e2e/` (набор «только чтение»): вход через форму `/cabinet` логином и паролем из секретов `STP_CHECK_LOGIN`, `STP_CHECK_PASSWORD`, открытие списка проектов, открытие калькулятора. Ничего не сохраняет.
3. **Повтор.** При падении тест повторяется один раз, чтобы случайный сбой сети не поднял тревогу.
4. **Отчёт.** `scripts/telegram-alert.sh`, только `sendMessage`. Скриншот падения кладётся в артефакты запуска, в Telegram не шлётся.
5. **Без отката.** Workflow не вызывает `rollback.sh` и не запускает выкладку.

## Зависимости

- Нужен аккаунт из `stp-check-account`, созданный на проде.
- Общий скрипт отправки в Telegram из `prod-storage-watch`.

## Проверка

- Ручной запуск workflow после создания аккаунта.
- Проверка падения: временно неверный пароль в тестовом запуске, сообщение приходит.
- `actionlint`.

## Затронутые модули (Graphify)

Планируемые файлы: `e2e/tests/prod-smoke.spec.ts` (новый), `.github/workflows/prod-smoke.yml` (новый), `scripts/telegram-alert.sh` (общий).

`python3 tools/graphify-impact.py e2e/tests/prod-smoke.spec.ts .github/workflows/prod-smoke.yml`:

- Оба файла новые, связей в графе нет.
- `deploy-prod.yml` и код приложения не меняются.

Итого затронуто модулей: 2 (`e2e/tests/prod-smoke.spec.ts`, `prod-smoke.yml`)
