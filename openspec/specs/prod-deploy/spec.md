# prod-deploy Specification

## Purpose

TBD - created by archiving change prod-pull-images. Update Purpose after archive.

## Requirements

### Requirement: Сборка боевых образов в GitHub Actions и публикация в GHCR
Workflow «Deploy production» ДОЛЖЕН (SHALL) собирать Docker-образы `api` и `web` для платформы `linux/amd64` из запрошенной метки выпуска на раннере GitHub Actions и публиковать их в GHCR (`ghcr.io/<owner>/multiframe-partner-api:<TAG>` и `multiframe-partner-web:<TAG>`) без передачи `VITE_CABINET_SWITCH`.

#### Scenario: Публикация образов метки
- **WHEN** запускается workflow «Deploy production» с подтверждением `deploy-prod` и корректной меткой `vX.Y.Z`
- **THEN** раннер собирает оба образа из кода этой метки, пушит их в GHCR под тегом `<TAG>` и не включает переключатель ролей стенда в бандл `web`

### Requirement: Выкладка на боевой ВМ без локальной сборки
Скрипт `deploy/release.sh` на боевой ВМ (при `BUILD_LOCAL=0`) ДОЛЖЕН (SHALL) скачивать готовые образы указанной метки из реестра и поднимать контейнеры командой `docker compose up -d --no-build`, ограничивая шаг установки 15 минутами и выполняя откат при `failure()` или `cancelled()`.

#### Scenario: Штатная выкладка из GHCR
- **WHEN** workflow передаёт на ВМ команду установки с `BUILD_LOCAL=0`
- **THEN** ВМ скачивает образы из GHCR (используя `PROD_REGISTRY_TOKEN` или fallback `GITHUB_TOKEN` через stdin без записи в `deploy/.env`) и запускает контейнеры без сборки

#### Scenario: Сбой или отмена шага установки
- **WHEN** шаг установки или проверки здоровья завершается ошибкой, таймаутом или отменой
- **THEN** запускается `deploy/rollback.sh`, который возвращает предыдущую метку из реестра (или из уже имеющегося локального образа при `ALLOW_LOCAL_IMAGE=1`) без запуска новой сборки

#### Scenario: Локальная сборка на своём сервере
- **WHEN** на стороннем сервере в окружении или в `deploy/.env` задано `BUILD_LOCAL=1`
- **THEN** `deploy/release.sh` собирает образы локально на этом сервере

### Requirement: Сохранение шагов стабильности при выкладке
Обновлённый workflow «Deploy production» ДОЛЖЕН (SHALL) сохранять тонкий бэкап S3 (`partners` в папку выкладки, `materials` в `_backups/materials-latest`), установку 30-минутной проверки на ВМ с оповещениями в Telegram, авточистку старых копий (`scripts/prune-backups.sh`) и имя workflow `Deploy production` для автоматического запуска `Prod smoke`.

#### Scenario: Успешная выкладка запускает полный контур стабильности
- **WHEN** образы опубликованы, выкладка на ВМ и проверка здоровья прошли успешно
- **THEN** в S3 создан тонкий бэкап, на ВМ обновлён 30-минутный монитор, старые копии почищены, а после завершения workflow автоматически запускается `Prod smoke`
