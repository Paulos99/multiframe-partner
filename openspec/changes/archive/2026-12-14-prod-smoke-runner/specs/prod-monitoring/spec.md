## ADDED Requirements

### Requirement: Автотест прода запускается на поддерживаемой системе
Workflow, которые ставят Playwright из `e2e/`, ДОЛЖНЫ работать на Ubuntu 24.04, пока эта версия Playwright не поддерживает Ubuntu 26.04.

#### Scenario: Установка Chromium для автотеста после выкатки
- **WHEN** запускается «Prod smoke» или «e2e smoke»
- **THEN** Chromium ставится без ошибки «Playwright does not support chromium on ubuntu26.04-x64», и тест доходит до сайта
