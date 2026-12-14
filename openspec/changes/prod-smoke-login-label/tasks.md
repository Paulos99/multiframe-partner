# Tasks

## 1. Исправление

- [ ] 1.1 `e2e/src/cabinet.ts`: `page.getByLabel('Пароль', { exact: true })` в функции `login`
- [ ] 1.2 Проверить, что других `getByLabel('Пароль')` без `exact: true` нет

## 2. Проверка

- [ ] 2.1 Прогнать e2e smoke (`e2e/tests/smoke.spec.ts`) локально или в CI «e2e smoke»: вход проходит
- [ ] 2.2 Обновить доску SDD (`node tools/sdd-board.mjs`)
- [ ] 2.3 Ручной запуск «Prod smoke» после слияния и выкатки: тест проходит
- [ ] 2.4 Когда «Prod smoke» зелёный, отметить выполненной задачу 2.3 в архивной спеке `prod-smoke-runner`
