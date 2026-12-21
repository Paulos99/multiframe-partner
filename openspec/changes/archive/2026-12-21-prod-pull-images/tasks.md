# Tasks

## 1. Перенос сборки в GitHub Actions и скрипты выкладки

- [x] 1.1 Обновить `.github/workflows/deploy-prod.yml` и зеркало `deploy/github-workflows/deploy-prod.yml`: перенести сборку и публикацию `web`/`api` в GHCR из PR #190, сохранить `prod-backup-slim`, установку 30-минутного монитора (Telegram), `scripts/prune-backups.sh` и имя `Deploy production` для `Prod smoke`; добавить fallback `PROD_REGISTRY_TOKEN || GITHUB_TOKEN`
- [x] 1.2 Перенести `deploy/release.sh`, `deploy/rollback.sh`, `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/ssh-with-registry.sh` и `deploy/examples/deploy-over-ssh.yml`
- [x] 1.3 Добавить и прогнать тесты `node --test scripts/release-deploy.test.mjs` (плюс `shellcheck` / разбор YAML)

## 2. Документация и проверка CI

- [x] 2.1 Обновить `docs/handover/` (`ENV.md`, `PROD_YC.md` и остальные handover-файлы из PR #190), сохранив `VITE_CABINET_SWITCH`, `prod-backup-slim` и раздел оповещений AncyBot
- [x] 2.2 Пересобрать доску SDD (`node tools/sdd-board.mjs`) и дождаться зелёного CI на PR

## 3. Проверка на проде и снижение RAM ВМ (B2)

- [x] 3.1 После слияния (по «да» Павла) проверить `deploy/.env` на `mfp-prod` (нет `BUILD_LOCAL=1`, сверить `VITE_*`) и прогнать выкладку текущей метки из GHCR, убедиться что `version.json`, `/cabinet-api/health` и `Prod smoke` зелёные
- [x] 3.2 Проверить/настроить `API_HEAP_MB` и `API_MEM_LIMIT` на `mfp-prod` и снизить RAM ВМ с 4 ГБ до 2 ГБ (−482 ₽/мес, после отдельного «да» Павла)

## Workflow follow-up

- После слияния нового PR закрыть устаревший PR #190 со ссылкой на заменивший PR.
- После подтверждения выкладки из GHCR выполнить `openspec archive prod-pull-images` и обновить доску SDD.
