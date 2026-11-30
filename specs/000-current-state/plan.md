# Implementation Plan: Архитектура текущего кабинета

**Branch**: `000-current-state` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Ретро-план по коду после слияния `main` от 30 ноября 2026 (запрос №184). Это карта того, как кабинет устроен сейчас. Новых модулей план не добавляет.

## Summary

Кабинет партнёра: PWA на React и один Node-обработчик без фреймворка. Общие правила ролей, схем и воронки лежат в `packages/shared`. Данные платформы: один JSON в S3 плюс отдельные объекты для фото, PDF и обучения. Боевой сервер ставит Docker по метке. Стенд владельца: статика на GitHub Pages и облачная функция Yandex Cloud за API-шлюзом. Код у обоих вариантов один.

## Technical Context

**Language/Version**: Node.js 22. Интерфейс: TypeScript, React 19.1, Vite 6.3.

**Primary Dependencies**: Интерфейс: Vite, vite-plugin-pwa, vitest, Playwright, библиотеки PDF и перетаскивания карточек (список в `apps/web/package.json`). API: `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `bcryptjs`, `jose`, `zod` 4. Своего веб-фреймворка у API нет.

**Storage**: S3-совместимое хранилище, регион по умолчанию `ru-central1`. `PARTNERS_BUCKET`: `platform-v2.json`, `analytics-events.json`, PDF, фото, `training/<компания>.json`. `MATERIALS_BUCKET`: методические материалы, ключи `materials/mat_…`. Бакеты не должны совпадать. Без `PARTNERS_BUCKET` деплой сам имя бакета не подставляет. Без `MATERIALS_BUCKET` загрузка файла отвечает 503 и не пишет байты в бакет кабинета.

**Testing**: `npm run check`: границы импортов, lint, `tsc -b`, тесты `node --test` и vitest. Браузер кабинета: `npm run test:e2e --prefix apps/web`. Корневой `e2e` только читает стенд.

**Target Platform**: Браузер, телефон и компьютер, PWA под путём `/cabinet`. API: контейнер Node 22 или облачная функция Yandex Cloud.

**Performance Goals**: Отдельной цифры в коде нет. `docs/handover/DEPLOY.md` описывает настройки внешнего прокси «около 2000 пользователей». Это настройка сервера, не измеренный предел приложения.

**Constraints**: Новый маршрут стенда владельца нужно добавить в `GATEWAY_PATHS`, иначе шлюз отвечает 404. На своём сервере nginx отдаёт весь префикс `/cabinet-api/` в контейнер API, список путей вести не нужно. Service worker не кэширует чужой origin. Страницы кабинета и калькулятор кэшируются отдельно (`apps/web/src/pwa/offlineShell.ts`). Боевая сборка с `VITE_DISABLE_DEMO=1`.

**Scale/Scope**: Все данные платформы, кроме файлов, лежат в одном JSON (`platform-v2.json` или `PLATFORM_KEY`). Старый `partners.json` мигрирует при первом чтении. Подключение другой базы описано в `docs/handover/DATA_LAYER.md`.

## Constitution Check

*GATE: для этого среза проверка пройдена, потому что код приложений не меняется.*

- Границы `apps/web` / `apps/api` / `packages/shared` не сдвигались.
- Секреты в новые файлы не записывались. `.graphifyignore` отсекает `.env`, ключи и `node_modules`.
- Выпуск, метки и боевой сервер этот срез не трогает.
- Новая функциональность после этого среза идёт через `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`.

## Project Structure

### Documentation (this feature)

```text
specs/000-current-state/
├── spec.md    # что кабинет умеет, для кого, сценарии, долги
└── plan.md    # этот файл
```

Рядом остаются живые документы `docs/handover/`. Отдельные `research.md`, `data-model.md`, `contracts/` и `tasks.md` для ретро-снимка не заводились: контракт маршрутов уже лежит в `docs/handover/API_ROUTES.md`.

### Source Code (repository root)

```text
apps/web/                 React 19, Vite, PWA
  src/partner/            кабинет: вход, проекты, комнаты, материалы, аналитика, офлайн
  src/screens/            экраны проблемомера
  src/state/              модель комнаты и акустический расчёт
  src/trainer/            тренажёр возражений
  src/analytics/          события проблемомера
  src/pwa/                обновление установленного приложения
  public/calculator/      встроенный калькулятор (отдельные скрипты, iframe)
  public/sw-sync.js       фоновая выгрузка очереди
apps/api/                 обработчик index.js и server.mjs
  security.js             пароли, JWT, ограничения частоты
  activation.js           ссылки входа
  registration.js         регистрация владельца
  staffJoin.js            заявки сотрудников
  platformStore.js        чтение и запись platform-v2.json
  objectStore.js          S3
  projects.js             проекты
  roomPhotos.js           фото
  roomShare.js            ссылка клиенту
  calendar.js             выезды
  materialsRoutes.js      материалы, загрузка, multipart
  training.js             итоги обучения
  feedback.js             обращения
  validation.js           разбор тела запроса через схемы
  demoSeed.js             демо только для локальной машины и стенда
packages/shared/          роли, схемы, воронка, города, цены, этапы комнат
infra/                    deploy_yc.py, GATEWAY_PATHS, архив функции
deploy/                   Docker, nginx, release.sh, rollback.sh
e2e/                      чтение боевого сервера
scripts/                  architecture-check
```

Интерфейс и API не импортируют друг друга. Общий код подключается из `packages/shared`. Схемы собирает `createSchemas(z)`: zod передаёт вызывающая сторона, поэтому один файл схем работает и в API, и в интерфейсе.

## Как запрос доходит до данных

Браузер (PWA) ходит по HTTPS на свой сервер или на стенд.

Свой сервер (`docs/handover/OVERVIEW.md`):

```text
Браузер → внешний прокси → контейнер web (nginx)
  /cabinet/       статика
  /cabinet-api/   контейнер api (server.mjs) → S3
```

Стенд владельца: статика на GitHub Pages, API за шлюзом Yandex Cloud, та же функция и те же ключи в бакете.

Сессия: JWT HS256, 12 часов, секрет `JWT_SECRET`. Смена ключа через `JWT_SECRET_PREVIOUS`.

## Модули по сценариям

| Сценарий | Интерфейс | API и общие правила |
| --- | --- | --- |
| Вход, активация, регистрация, заявка сотрудника | `LoginScreen`, `ActivationScreen`, `RegisterScreen`, `JoinStatusScreen` | `security.js`, `activation.js`, `registration.js`, `staffJoin.js` |
| Проблемомер | `src/screens/*`, `src/state/*` | PDF профиля через документы комнаты |
| Калькулятор и смета | `public/calculator`, `cabinetCalc.ts`, `CalcSaveToProject` | документы `kind: 'estimate'` |
| Проекты и комнаты | `ProjectDesk`, `ProjectsCabinet`, `ObjectsPanel` | `projects.js`, `packages/shared/roomStage.js`, `projectAccess.js` |
| Фото и ссылка клиенту | `src/partner/photos/*`, `SharedRoomPage` | `roomPhotos.js`, `roomShare.js` |
| Обучение | `MaterialsPanel`, `src/trainer/*`, `trainingSync.ts` | `materialsRoutes.js`, `training.js`, `materialsLib.js` |
| Аналитика и воронка | `AnalyticsDashboard`, `JourneyFunnel`, `PeriodSummary` | `packages/shared/clientJourney.js`, `periodSummary.js` |
| Офлайн на объекте | `offlineQueue.ts`, `syncEngine.ts`, `offlineDb.ts`, `src/pwa/offlineShell.ts` | конфликт версии комнаты: `packages/shared/conflictKeep.js` |

Полный список путей: `docs/handover/API_ROUTES.md`. Источник списка для шлюза: `GATEWAY_PATHS` в `infra/deploy_yc.py`.

## Выпуск

- Слияние в `main` обновляет стенд владельца.
- Боевой `https://stp-multiframe.ru/cabinet` обновляется меткой `vX.Y.Z` на проверенном `main`. Команда: `./deploy/release.sh vX.Y.Z`, откат: `./deploy/rollback.sh`.
- Архив облачной функции собирает `infra/function_bundle.py`. Перед загрузкой в облако `infra/deploy_yc.py` проверяет zip: `npm ci` и импорт точки входа без ключей и без сети.

## Долги

Список и источники: раздел «Открытые задачи и долги» в [spec.md](./spec.md). Кратко: схема калькулятора без сети уже считается, PDF-файл и единая очередь ещё нет. Воронка инструментов считается по `sessionId`. Старые документы `spec` не мигрированы. Скрипт тестового объекта монтажника в README помечен как требующий обновления. Несколько запросов на слияние остаются открытыми и этим срезом не вливаются.
