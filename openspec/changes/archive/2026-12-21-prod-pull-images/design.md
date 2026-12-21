# План: сборка образов прода в GitHub Actions и скачивание из GHCR

## Архитектура выкладки

1. **Сборка и публикация в GitHub Actions (`.github/workflows/deploy-prod.yml`):**
   - Workflow запрашивает `permissions: contents: read` и `packages: write`.
   - Шаг «Код метки» делает checkout запрошенной метки `inputs.tag`.
   - Шаг «Сборка и публикация образов» (таймаут 40 мин) логинится в `ghcr.io` по `GITHUB_TOKEN` и собирает `linux/amd64` образы через `docker buildx build --push`:
     - `ghcr.io/paulos99/multiframe-partner-api:<TAG>` из `deploy/Dockerfile.api`;
     - `ghcr.io/paulos99/multiframe-partner-web:<TAG>` из `deploy/Dockerfile.web` с `BUILD_ID=<TAG>`, `VITE_BASE=/cabinet`, `VITE_API_URL=/cabinet-api`, `VITE_DISABLE_DEMO=1` и опциональными `PROD_VITE_*` (при этом `VITE_CABINET_SWITCH` не задаётся, чтобы встроенная проверка `scripts/cabinet-switch-bundle.mjs` гарантировала отсутствие переключателя ролей стенда в боевом бандле).
   - После публикации workflow делает checkout `github.sha` (полный доступ к `scripts/` и `deploy/` из актуального `main`).

2. **Сохранение всех шагов стабильности из текущего `main`:**
   - **Тонкий бэкап (`prod-backup-slim`, #207):** `PARTNERS_BUCKET` копируется целиком в `_backups/<STAMP>-<TAG>/partners`, `MATERIALS_BUCKET` синхронизируется инкрементально в единую папку `_backups/materials-latest`.
   - **Проверка здоровья:** локальные `/cabinet/version.json` (`"id":"$TAG"`) и `/cabinet-api/health` (`"ok":true`) на `127.0.0.1:8081` плюс внешний `https://partner.stp-multiframe.ru/cabinet-api/health`.
   - **30-минутный монитор на ВМ (`prod-alerts`, #210):** шаг `if: success()` копирует `deploy/install-prod-monitor.sh`, `deploy/prod-monitor.sh` и `scripts/telegram-alert.sh`, передаёт `TELEGRAM_ALERT_BOT_TOKEN` и `TELEGRAM_ALERT_CHAT_ID` через stdin (при сбое только предупреждение).
   - **Авточистка копий (`prod-backup-slim`, #207):** `bash scripts/prune-backups.sh` с `KEEP=2`, `DRY_RUN=false` (при сбое только предупреждение).
   - **Автотест прода (`Prod smoke`, #211/#213/#216):** имя workflow остаётся ровно `Deploy production`, поэтому `.github/workflows/prod-smoke.yml` продолжает автоматически запускаться по `workflow_run` при `conclusion == 'success'` и `vars.PROD_SMOKE_ENABLED == 'true'`.

3. **Установка и откат на ВМ без сборки:**
   - Перед запуском на ВМ копируется актуальный `deploy/release.sh` (чтобы старая метка на ВМ не вернула локальную сборку), запуск идёт с `FORCE=1 BUILD_LOCAL=0` и таймаутом 15 минут.
   - **Fallback токена для первого прогона GHCR:** новые пакеты в GHCR по умолчанию создаются приватными даже для публичного репозитория. Чтобы первый запуск не упал с 401 на `docker compose pull`, шаг установки и шаг отката передают в `deploy/ssh-with-registry.sh` токен `PROD_REGISTRY_TOKEN || GITHUB_TOKEN` через stdin SSH (в `deploy/.env` и в журнал он не попадает; скрипт проверяет отсутствие токена в `deploy/.env`). После первой публикации пакеты можно перевести в Public, тогда ручной запуск на ВМ тоже не потребует токена.
   - Откат (`deploy/rollback.sh`) срабатывает и при `failure()`, и при `cancelled()` (таймаут или ручная отмена). Если предыдущей метки ещё нет в GHCR, флаг `ALLOW_LOCAL_IMAGE=1` поднимает уже собранный локально образ без запуска новой сборки.

4. **Подготовка к снижению RAM ВМ до 2 ГБ (B2):**
   - В `deploy/docker-compose.yml` по умолчанию стоят `API_HEAP_MB:-1536` и `API_MEM_LIMIT:-3g`. Перед сменой RAM `mfp-prod` с 4 ГБ на 2 ГБ нужно проверить и при необходимости снизить эти значения в `/opt/multiframe-cabinet/deploy/.env` (например `API_HEAP_MB=1024`, `API_MEM_LIMIT=1400m`), чтобы Node + nginx + Caddy стабильно работали в 2 ГБ.

## Файлы, переносимые из PR #190 на актуальный `main`

- `.github/workflows/deploy-prod.yml` — слияние изменений PR #190 с шагами из `main` (#207, #210) + fallback `PROD_REGISTRY_TOKEN || GITHUB_TOKEN`.
- `deploy/github-workflows/deploy-prod.yml` — синхронизация с `.github/workflows/deploy-prod.yml`.
- `deploy/release.sh`, `deploy/rollback.sh`, `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/ssh-with-registry.sh` (новый), `deploy/examples/deploy-over-ssh.yml`.
- `scripts/release-deploy.test.mjs` (новый, 13 unit-тестов на pull без `--build`, `BUILD_LOCAL=1`, откат, отсутствие печати токена).
- Документация `docs/handover/{BUILD,DEPLOY,ENV,OWNER_WORKFLOW,PROD_YC,RELEASE,SELF_HOST,STAGING_VS_PROD}.md` (с сохранением `VITE_CABINET_SWITCH` в `ENV.md` и разделов `prod-backup-slim` + AncyBot в `PROD_YC.md`).

## Затронутые модули (Graphify)

Планируемые файлы: `.github/workflows/deploy-prod.yml`, `deploy/github-workflows/deploy-prod.yml`, `deploy/release.sh`, `deploy/rollback.sh`, `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/ssh-with-registry.sh` (новый), `scripts/release-deploy.test.mjs` (новый).

`python3 tools/graphify-impact.py .github/workflows/deploy-prod.yml deploy/release.sh deploy/rollback.sh deploy/docker-compose.yml deploy/.env.example deploy/github-workflows/deploy-prod.yml`:

- `.github/workflows/deploy-prod.yml`: импортируют — никто; зависит от — ничего.
- `deploy/release.sh`: импортируют — никто; зависит от — ничего.
- `deploy/rollback.sh`: импортируют — никто; зависит от — ничего.
- `deploy/docker-compose.yml`: импортируют — никто; зависит от — ничего.
- `deploy/.env.example`: импортируют — никто; зависит от — ничего.
- `deploy/github-workflows/deploy-prod.yml`: импортируют — никто; зависит от — ничего.

Вне графа (Graphify не разбирает связи между YAML/shell/Docker и окружением):
- `.github/workflows/prod-smoke.yml` — подписан на `workflow_run` от `Deploy production`.
- `deploy/Dockerfile.web` и `scripts/cabinet-switch-bundle.mjs` — вызываются при сборке `web` в GitHub Actions.
- `deploy/install-prod-monitor.sh`, `deploy/prod-monitor.sh`, `scripts/prune-backups.sh`, `scripts/telegram-alert.sh` — вызываются шагами `deploy-prod.yml`.
- `/opt/multiframe-cabinet/deploy/.env` на ВМ `mfp-prod` — лимиты `API_HEAP_MB` / `API_MEM_LIMIT` и отсутствие `BUILD_LOCAL=1`.

Итого затронуто: 7 модулей (`deploy-prod.yml`, `deploy/github-workflows/deploy-prod.yml`, `release.sh`, `rollback.sh`, `docker-compose.yml`, `.env.example`, `ssh-with-registry.sh`)
