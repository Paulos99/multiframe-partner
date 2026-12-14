# Дизайн

## Решения

1. **Закрепить систему, а не обновлять Playwright.** `runs-on: ubuntu-24.04` в задаче, которая ставит Chromium. Это одна строка, версия тестов и скриншоты не меняются. Обновление Playwright в `e2e/` может поменять поведение тестов, это отдельная задача на потом.
2. **Только где ставится Playwright.** Проверены все workflow в `.github/workflows`: Chromium ставится в `prod-smoke.yml`, `e2e-smoke.yml` и `ui-package-checks.yml`. Первые два используют `e2e/` с Playwright 1.56.1, третий `apps/web` с Playwright 1.64.1, который Ubuntu 26.04 поддерживает.
3. **Комментарий в YAML** рядом с `runs-on`, чтобы при следующем обновлении было понятно, почему версия закреплена.

## Риски

- GitHub когда-нибудь снимет Ubuntu 24.04 с поддержки. Тогда нужно обновить Playwright в `e2e/` до версии с поддержкой новой Ubuntu.
- «UI package checks» может упасть на той же ошибке, если его Playwright откатят ниже версии с поддержкой 26.04.

## Проверка

- `actionlint`.
- Ручной запуск «Prod smoke» после слияния: установка Chromium проходит, тест доходит до сайта.

## Затронутые модули (Graphify)

Планируемые файлы: `.github/workflows/prod-smoke.yml`, `.github/workflows/e2e-smoke.yml`.

`python3 tools/graphify-impact.py .github/workflows/prod-smoke.yml .github/workflows/e2e-smoke.yml`:

- Импортируют их: никто.
- Сами зависят от: ничего.
- Код приложения и выкладка не меняются.

Итого затронуто модулей: 2 (`prod-smoke.yml`, `e2e-smoke.yml`)
