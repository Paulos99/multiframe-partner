# Дизайн

## Решения

1. **Материалы:** бакет материалов в репозитории не описан как версионированный, поэтому его состояние не угадываем. Берём инкрементальную копию в одну папку `_backups/materials-latest/` через `aws s3 sync` без `--delete` (копия не теряет файлы, удалённые в источнике). Старые версии перезаписанных файлов уходят по правилу бакета через 30 дней.
2. **Копия данных** остаётся в папке выкладки, чтобы можно было откатить данные к моменту выкладки. Размер около 0,4 ГБ на папку, две папки это менее 1 ГБ.
3. **Чистка** — `scripts/prune-backups.sh`, одна логика для выкладки и ручного запуска:
   - Папки копий ищутся через `list-object-versions --delimiter /` (видит и папки, у которых остались только старые версии). Подходит только имя `_backups/<8 цифр>T<6 цифр>Z-<тег>/`.
   - Сортировка по имени (метка времени UTC), остаются `KEEP` новейших (по умолчанию 2). Папка неудачной попытки тоже считается по имени.
   - Для каждой лишней папки берутся все `Versions` и `DeleteMarkers` (с фильтром `startswith(префикс)`) и удаляются через `delete-objects` пачками по 1000.
   - В журнал идут только числа и ГБ; ключи не печатаются. Любая ошибка удаления даёт ненулевой код.
   - `KEEP` — целое от 1, `DRY_RUN` — `true` или `false`, иначе отказ.
   - Для Яндекс Object Storage заданы `AWS_REQUEST_CHECKSUM_CALCULATION=when_required` и `AWS_RESPONSE_CHECKSUM_VALIDATION=when_required`: новые контрольные суммы AWS CLI он по умолчанию не принимает.
4. **Deploy production:** добавлен `actions/checkout` только с папкой `scripts`; чистка идёт последним шагом после проверки здоровья, чтобы не удлинять выкладку и не чистить после неудачной. Сбой чистки: `|| echo "::warning::..."`, выкладка зелёная.
5. **Prune prod backups:** `workflow_dispatch` с `confirm=prune-backups`, `dry_run` (по умолчанию `true`), `keep`. Окружение `production` (то же подтверждение) и `concurrency: deploy-prod`, чтобы не работать одновременно с выкладкой.
6. Копия `deploy/github-workflows/deploy-prod.yml` давно отстаёт от `.github/workflows` и не правится.

## Проверка

- `scripts/prune-backups.test.sh` (запускается из `node --test scripts/*.test.mjs`): выбор папок на поддельном списке, на поддельном `aws` проба ничего не удаляет, боевой прогон шлёт пачки 1000/1000/503/1, ключи вне префикса не удаляются, ошибка удаления даёт код 1, неверные `KEEP`/`DRY_RUN` отклоняются.
- `shellcheck` на обоих скриптах и `actionlint` на обоих workflow без замечаний.
- Чего локально проверить нельзя: настоящий `aws` и Яндекс (нет ключей). Первый боевой запуск начинаем с `dry_run=true`.

## Затронутые модули (Graphify)

`python3 tools/graphify-impact.py scripts/prune-backups.sh scripts/prune-backups.test.mjs .github/workflows/deploy-prod.yml .github/workflows/prune-prod-backups.yml docs/handover/PROD_YC.md`:

- `scripts/prune-backups.sh`: его запускает тест `scripts/prune-backups.test.sh`; сам ни от чего не зависит (в графе его вызывают только workflow, а их связи граф не видит).
- `scripts/prune-backups.test.sh` и `scripts/prune-backups.test.mjs`: тест запускается через `node --test scripts/*.test.mjs`; больше никто не зависит.
- `.github/workflows/deploy-prod.yml`: изменённый шаг копии и новый шаг чистки; в граф кода не входит.
- `.github/workflows/prune-prod-backups.yml`: новый, никто не импортирует.
- `docs/handover/PROD_YC.md`: описание копий.
- Графу не видно: настоящие бакеты Яндекса и секреты GitHub; код приложения (`apps/api`, `apps/web`) не затронут.

Итого затронуто модулей: 6 (`scripts/prune-backups.sh`, `scripts/prune-backups.test.sh`, `scripts/prune-backups.test.mjs`, `deploy-prod.yml`, `prune-prod-backups.yml`, `docs/handover/PROD_YC.md`)
