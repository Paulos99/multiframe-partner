# Дизайн

## Решения

1. **Признак аккаунта.** В записи пользователя поле `checkAccount: true`. Его ставит только служебный скрипт создания аккаунта, через кабинет его выставить нельзя.
2. **Текущая роль.** Маршрут `POST /auth/check-role` с телом `{ role }`. Сервер проверяет `checkAccount` у пользователя из токена, проверяет, что роль из списка шести, и выдаёт новый токен с выбранной ролью. В `/auth/me` для такого аккаунта добавляется `checkAccount: true` и текущая роль. Права считаются по текущей роли обычными правилами `packages/shared/rolePermissions.js`.
3. **Доступ к данным по ролям.** В ролях партнёра аккаунт видит данные своей скрытой организации «Проверка СТП», в роли админа и менеджера StP видит сеть так же, как эти роли. Скрытая организация тоже помечена и исключена из всех списков.
4. **Скрытие.** Одно общее правило `isCheckAccount(user)` в `packages/shared`, его применяют: агрегатор аналитики (по образцу исключения админов StP в `networkAdminScope`), `GET /admin/partners`, рейтинг партнёров, счётчики админа, списки команды. Запись событий аналитики и журнала активности для такого аккаунта пропускается.
5. **Интерфейс.** Новый отдельный компонент переключателя роли, видимый только при `checkAccount: true` из `/auth/me`. Папка `cabinetSwitch/` стенда не трогается. Новых строк-маркеров демо-переключателя он не содержит, проверка `cabinet-switch-bundle.mjs` остаётся зелёной.
6. **Создание на проде.** `apps/api/checkAccountSeed.mjs` (вместо `scripts/create-check-account.mjs`: папка `apps/api/scripts` в образ не попадает) запускается в контейнере API workflow «Create check account» (ручной запуск через окружение production). Логин и пароль из секретов идут через stdin. Перед записью копия документа в `_backups/check-account-before-<метка>.json`. Повторный запуск безопасен. `deploy-prod.yml` не меняется.

## Решённый вопрос

Должен ли «Проверка СТП» в ролях партнёра, замерщика и монтажника видеть только свои тестовые проекты в скрытой организации или ещё и проекты настоящих партнёров? Решение Павла 2026-12-14: только свои тестовые проекты в скрытой организации. Роли StP видят сеть как обычно.

## Проверка

- Тесты API: смена роли проверочным аккаунтом на каждую из шести ролей; 403 для каждой обычной роли; аккаунт не виден в аналитике, списке партнёров, рейтинге и счётчиках; его события не пишутся.
- Тесты интерфейса: переключатель виден только при `checkAccount: true`.
- `node scripts/cabinet-switch-bundle.mjs dist` после боевой сборки: демо-переключателя нет.

## Затронутые модули (Graphify)

Планируемые файлы: `apps/api/index.js`, `packages/shared/checkAccount.js` (новый), `apps/web/src/partner/checkAccountSwitch/CheckRoleSwitcher.tsx` (новый), `apps/web/src/app-shell/CabinetChrome.tsx` (место кнопки), `scripts/create-check-account.mjs` (новый).

`python3 tools/graphify-impact.py apps/api/index.js packages/shared/checkAccount.js apps/web/src/partner/checkAccountSwitch/CheckRoleSwitcher.tsx apps/web/src/app-shell/CabinetChrome.tsx scripts/create-check-account.mjs`:

- `apps/api/index.js`: вход, `/auth/me`, новый маршрут смены роли, фильтры аналитики, списка партнёров, рейтинга и счётчиков. Его вызывают тесты `analyticsAdminExclusion.test.js`, `securityHardening.test.js`, `staffDrill.test.js`.
- `packages/shared/checkAccount.js`: новое общее правило `isCheckAccount`, пока никто не импортирует.
- `apps/web/src/partner/checkAccountSwitch/CheckRoleSwitcher.tsx`: новый переключатель проверочного аккаунта.
- `apps/web/src/app-shell/CabinetChrome.tsx`: сюда ставится кнопка; его использует `apps/web/src/partner/CabinetScreen.tsx`.
- `scripts/create-check-account.mjs`: новый скрипт создания аккаунта.
- Демо-переключатель `apps/web/src/partner/cabinetSwitch/` и `scripts/cabinet-switch-bundle.mjs` не меняются.

Итого затронуто модулей: 9 (`apps/api/index.js`, `analyticsAdminExclusion.test.js`, `securityHardening.test.js`, `staffDrill.test.js`, `packages/shared/checkAccount.js`, `CheckRoleSwitcher.tsx`, `CabinetChrome.tsx`, `CabinetScreen.tsx`, `scripts/create-check-account.mjs`)
