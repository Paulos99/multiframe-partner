#!/usr/bin/env bash
# Сколько места занято в бакете данных рабочего сервиса, вместе со всеми старыми версиями объектов
# (бакет с версионированием, старые версии тоже занимают место и удаляются правилом бакета через 30 дней).
# Только чтение: list-object-versions. Ничего не удаляет и не меняет.
# Печатает строки: BYTES=<сумма> LIMIT_BYTES=<лимит> PERCENT=<процент с одним знаком> LEVEL=ok|warn
# Ключи объектов и секреты не печатаются.
#
# Переменные: PARTNERS_BUCKET (обязательно), AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, S3_ENDPOINT,
#   LIMIT_GB (по умолчанию 50), THRESHOLD_PERCENT (по умолчанию 70), VERSIONS_JSON (файл вместо запроса, для тестов).
set -euo pipefail

LIMIT_GB="${LIMIT_GB:-50}"
THRESHOLD_PERCENT="${THRESHOLD_PERCENT:-70}"
LIMIT_BYTES=$(( LIMIT_GB * 1024 * 1024 * 1024 ))

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [[ -n "${VERSIONS_JSON:-}" ]]; then
  cp "$VERSIONS_JSON" "$work/v.json"
else
  : "${PARTNERS_BUCKET:?PARTNERS_BUCKET не задан}"
  # AWS CLI сам проходит все страницы списка.
  if ! aws --endpoint-url "${S3_ENDPOINT:-https://storage.yandexcloud.net}" s3api list-object-versions \
      --bucket "$PARTNERS_BUCKET" --output json > "$work/v.json" 2> "$work/err"; then
    echo "storage-usage: не удалось получить список версий" >&2
    exit 1
  fi
fi

# Пустой бакет: aws печатает пустой ответ или {}.
if [[ ! -s "$work/v.json" ]]; then echo '{}' > "$work/v.json"; fi
BYTES=$(jq '[(.Versions // [])[].Size] | add // 0' "$work/v.json")
COUNT=$(jq '(.Versions // []) | length' "$work/v.json")

read -r PERCENT LEVEL < <(awk -v b="$BYTES" -v l="$LIMIT_BYTES" -v t="$THRESHOLD_PERCENT" 'BEGIN {
  p = b * 100 / l; printf "%.1f %s\n", p, (p > t ? "warn" : "ok") }')

echo "BYTES=$BYTES"
echo "VERSIONS=$COUNT"
echo "LIMIT_BYTES=$LIMIT_BYTES"
echo "PERCENT=$PERCENT"
echo "LEVEL=$LEVEL"
awk -v b="$BYTES" -v l="$LIMIT_BYTES" -v p="$PERCENT" 'BEGIN { printf "Занято %.1f ГБ из %.0f ГБ (%s%%)\n", b/1073741824, l/1073741824, p }'
