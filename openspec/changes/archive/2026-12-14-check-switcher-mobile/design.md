# Дизайн

## Решения

1. **Место кнопки.** `CheckRoleSwitcher` убран из блока действий шапки `CabinetChrome.tsx` и рисуется через `createPortal` в `document.body`, чтобы `position: fixed` не зависел от transform и фильтров родителей.
2. **Кнопка.** «Пилюля» в стиле прежнего переключателя: пунктирная рамка `var(--cab-border-strong)`, фон карточки, значок смены и короткая подпись роли (`CHECK_ROLE_SHORT_LABELS`). `right` и `bottom` учитывают safe-area. На ПК и на телефоне `bottom: calc(76px + safe-area)`: на телефоне это выше нижней панели (около 65 px), на ПК выше плашки «Установить».
3. **Окно выбора.** `role="dialog"`, `aria-modal`, список ролей как `radiogroup`, текущая роль `aria-checked="true"` и выделена цветом акцента. На ПК окно по центру, на телефоне лист снизу. Закрытие: выбор роли, клик по фону, Esc или крестик. Фокус при открытии ставится на текущую роль, после Esc возвращается на кнопку.
4. **Смена роли.** Тот же `apiCheckRole` и перезагрузка страницы, что и раньше. Выбор текущей роли просто закрывает окно.
5. **Видимость.** Как раньше: только при `checkAccount: true` и списке ролей от сервера. Другим пользователям компонент ничего не рисует.

## Проверка

- e2e `check-account.spec.ts`: переключение через окно, закрытие по Esc и по фону, отметка текущей роли; на 390 и 360 px во всех шести ролях `document.scrollWidth <= ширины окна`, кнопки нет в шапке, кнопка целиком в экране и стоит над нижней панелью.
- Замер Playwright на локальной фикстуре `apps/web/e2e/api-server.mjs` для проверочного и обычных аккаунтов на 360, 390 и 1440 px.
- `node scripts/cabinet-switch-bundle.mjs dist` после боевой сборки.

## Затронутые модули (Graphify)

Планируемые файлы: `apps/web/src/partner/checkAccountSwitch/CheckRoleSwitcher.tsx`, `CheckRoleSwitcher.module.css`, `checkRoleSwitch.ts`, `apps/web/src/app-shell/CabinetChrome.tsx`, `apps/web/e2e/check-account.spec.ts`.

`python3 tools/graphify-impact.py apps/web/src/partner/checkAccountSwitch/CheckRoleSwitcher.tsx apps/web/src/partner/checkAccountSwitch/checkRoleSwitch.ts apps/web/src/app-shell/CabinetChrome.tsx apps/web/e2e/check-account.spec.ts`:

- `apps/web/src/app-shell/CabinetChrome.tsx`: отсюда убирается переключатель из шапки; его использует `apps/web/src/partner/CabinetScreen.tsx`. Сам он зависит от `MobileProfile.tsx`, `ProfileMenu.tsx`, `Sidebar.tsx`, `ThemeToggle.tsx`, `usePhoneLayout.ts`, `CabinetBrand.tsx`, `PartnerContext.tsx`, `motionBits.tsx` — они не меняются.
- `CheckRoleSwitcher.tsx`, `checkRoleSwitch.ts`, `check-account.spec.ts`: граф собран до появления аккаунта «Проверка СТП» и связей для них не показывает. По коду `CheckRoleSwitcher` импортирует `CabinetChrome.tsx` и `checkRoleSwitch.ts`.

Итого затронуто модулей: 5 по графу, по коду 6 (плюс `CabinetScreen.tsx` как пользователь каркаса, без правок).
