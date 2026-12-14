#!/usr/bin/env bash
# Проверка восстановления из резервной копии (OpenSpec backup-restore-drill).
# Берёт самую новую папку _backups/<ГГГГММДДTЧЧММССZ>-<метка>/ из бакета прода, скачивает из неё
# только platform-v2.json на машину проверки и поднимает API кабинета на этом файле (PLATFORM_FILE, без бакета).
# Проверяет: данные читаются, есть пользователи, организации и проекты, работает вход временной учётки,
# /auth/me и список проектов. Временная учётка живёт только в локальной копии.
#
# ТОЛЬКО ЧТЕНИЕ БАКЕТА: здесь есть лишь «aws s3 ls» и «aws s3 cp <s3://…> <локальный файл>».
# Никаких sync, rm, mv, put/delete-object и копирования в бакет: это проверяет scripts/backup-restore-drill.test.mjs.
# Ключи объектов, логины и пароли в журнал не печатаются.
#
# Команды:
#   backup-restore-drill.sh select   — из списка префиксов на stdin печатает самую новую папку копии
#   backup-restore-drill.sh run      — полная проверка
# Переменные для run: PARTNERS_BUCKET, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY (из секретов PROD_*),
#   API_DIR (каталог apps/api нужной метки), S3_ENDPOINT, DRILL_LOCAL_FILE (локальный файл вместо бакета, для проверки),
#   DRILL_PORT (по умолчанию 18080). Итог: строки DRILL_RESULT=... и DRILL_STAMP=... (и в GITHUB_OUTPUT, если задан).
set -euo pipefail

BACKUP_DIR_RE='^_backups/[0-9]{8}T[0-9]{6}Z-[^/]+/$'

select_latest_dir() {
  { grep -E "$BACKUP_DIR_RE" || true; } | LC_ALL=C sort | tail -n 1
}

s3_read() { aws --endpoint-url "${S3_ENDPOINT:-https://storage.yandexcloud.net}" s3 "$@"; }

list_backup_dirs() {
  # «aws s3 ls» печатает папки строками «PRE <имя>/».
  s3_read ls "s3://${PARTNERS_BUCKET}/_backups/" | awk '$1 == "PRE" { print "_backups/" $2 }'
}

emit() {
  echo "$1=$2"
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then echo "$1=$2" >> "$GITHUB_OUTPUT"; fi
}

fail() {
  emit DRILL_RESULT "fail"
  emit DRILL_REASON "$1"
  echo "Проверка восстановления не прошла: $1" >&2
  exit 1
}

run_drill() {
  local api_dir port prefix stamp pass jwt code token
  pid=""
  work=""
  api_dir="${API_DIR:-apps/api}"
  port="${DRILL_PORT:-18080}"
  work=$(mktemp -d)
  trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
  if [[ -n "${DRILL_LOCAL_FILE:-}" ]]; then
    cp "$DRILL_LOCAL_FILE" "$work/platform.json"
    stamp="local"
  else
    [[ -n "${PARTNERS_BUCKET:-}" ]] || fail "не задан бакет"
    prefix=$(list_backup_dirs | select_latest_dir) || true
    [[ -n "$prefix" ]] || fail "в бакете нет папок копий"
    stamp=$(sed -E 's#^_backups/([0-9]{8}T[0-9]{6}Z)-.*#\1#' <<< "$prefix")
    s3_read cp "s3://${PARTNERS_BUCKET}/${prefix}partners/platform-v2.json" "$work/platform.json" --only-show-errors \
      || fail "не удалось скачать данные копии"
  fi
  emit DRILL_STAMP "$stamp"

  pass="drill-$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')-9"
  jwt=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
  # Счёт записей и временная учётка в локальной копии. Пароль приходит через окружение, не в аргументах.
  DRILL_PASS="$pass" node --input-type=module -e "
    import { readFileSync, writeFileSync } from 'node:fs';
    import { createRequire } from 'node:module';
    import { resolve } from 'node:path';
    const require = createRequire(resolve(process.argv[1], 'package.json'));
    const bcrypt = require('bcryptjs');
    const file = process.argv[2];
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const users = (doc.users || []).length, orgs = (doc.orgs || []).length, objects = (doc.objects || []).length;
    console.log('COUNTS users=' + users + ' orgs=' + orgs + ' objects=' + objects);
    if (!users || !orgs || !objects) { console.error('В копии пусто'); process.exit(3); }
    doc.users.push({ id: 'u_restore_drill', login: 'restore.drill.check', role: 'admin', orgId: null,
      displayName: 'Проверка восстановления', passwordHash: bcrypt.hashSync(process.env.DRILL_PASS, 10),
      welcomeVideoSeenAt: new Date().toISOString(), createdAt: new Date().toISOString() });
    writeFileSync(file, JSON.stringify(doc));
  " "$api_dir" "$work/platform.json" > "$work/counts.txt" || fail "данные копии не читаются или пустые"
  emit DRILL_COUNTS "$(sed 's/^COUNTS //' "$work/counts.txt" | tr ' ' ',')"

  # API без бакета и без ключей облака: только локальный файл.
  env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u PARTNERS_BUCKET -u MATERIALS_BUCKET \
    PLATFORM_FILE="$work/platform.json" JWT_SECRET="$jwt" DEMO_SEED=0 WELCOME_VIDEO=off \
    HOST=127.0.0.1 PORT="$port" NODE_ENV=production \
    node "$api_dir/server.mjs" > "$work/api.log" 2>&1 &
  pid=$!
  for _ in $(seq 1 30); do
    curl -fsS "http://127.0.0.1:${port}/health" > /dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS "http://127.0.0.1:${port}/health" | grep -q '"ok":true' || fail "API на копии не запустился"

  jq -n --arg l 'restore.drill.check' --arg p "$pass" '{login: $l, password: $p}' > "$work/login.json"
  code=$(curl -sS -o "$work/login-out.json" -w '%{http_code}' -H 'Content-Type: application/json' \
    --data @"$work/login.json" "http://127.0.0.1:${port}/auth/login")
  [[ "$code" == "200" ]] || fail "вход не работает (код $code)"
  token=$(jq -r '.token // empty' "$work/login-out.json")
  [[ -n "$token" ]] || fail "вход не вернул токен"
  code=$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $token" "http://127.0.0.1:${port}/auth/me")
  [[ "$code" == "200" ]] || fail "/auth/me не отвечает (код $code)"
  code=$(curl -sS -o "$work/objects.json" -w '%{http_code}' -H "Authorization: Bearer $token" "http://127.0.0.1:${port}/objects")
  [[ "$code" == "200" ]] || fail "список проектов не открылся (код $code)"
  jq -e 'type == "object" or type == "array"' "$work/objects.json" > /dev/null || fail "список проектов не читается"
  emit DRILL_RESULT "ok"
  echo "Копия ${stamp} восстанавливается"
}

case "${1:-run}" in
  select) select_latest_dir ;;
  run) run_drill ;;
  *) echo "Неизвестная команда: $1" >&2; exit 2 ;;
esac
