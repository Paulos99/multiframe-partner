#!/usr/bin/env bash
# Чистка старых резервных копий в бакете данных рабочего сервиса.
# Копии лежат в s3://PARTNERS_BUCKET/_backups/<ГГГГММДДTЧЧММССZ>-<метка>/ (бакет с включённым версионированием).
# Оставляем KEEP самых новых таких папок (по имени), у остальных удаляем все версии и маркеры удаления:
# обычное удаление место не освобождает, пока живы старые версии.
# Не трогаем: _backups/materials-latest/, одиночные файлы прямо в _backups/ и всё вне _backups/.
# В журнал попадают только числа и размеры, ключи объектов и секреты не печатаются.
#
# Переменные: PARTNERS_BUCKET (обязательно), AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY,
# KEEP (по умолчанию 2), DRY_RUN=true (только показать), S3_ENDPOINT.
set -euo pipefail

BATCH=1000
BACKUP_DIR_RE='^_backups/[0-9]{8}T[0-9]{6}Z-[^/]+/$'

s3api() { aws --endpoint-url "${S3_ENDPOINT:-https://storage.yandexcloud.net}" s3api "$@"; }

# Вход: префиксы по одному в строке. Выход: те из папок вида _backups/<метка времени>-<тег>/,
# которые надо удалить (все, кроме KEEP самых новых по имени). Остальное игнорируется.
select_prune_dirs() {
  local keep="$1"
  { grep -E "$BACKUP_DIR_RE" || true; } | LC_ALL=C sort | { head -n "-${keep}" || true; }
}

list_backup_dirs() {
  s3api list-object-versions --bucket "$PARTNERS_BUCKET" --prefix "_backups/" --delimiter "/" \
    --query 'CommonPrefixes[].Prefix' --output text | tr '\t' '\n'
}

# Удаляет все версии и маркеры удаления под одним префиксом. Печатает только счётчики.
prune_dir() {
  local prefix="$1" dry="$2" work listing items batches nver ndm bytes gb deleted=0 failed=0 batch resp nerr
  [[ "$prefix" =~ $BACKUP_DIR_RE ]] || { echo "Пропуск: префикс не похож на папку копии"; return 1; }
  work=$(mktemp -d)
  listing="$work/listing.json"
  items="$work/items.json"
  batches="$work/batches.jsonl"
  if ! s3api list-object-versions --bucket "$PARTNERS_BUCKET" --prefix "$prefix" --output json > "$listing" 2> "$work/err.txt"; then
    echo "  ${prefix}: не удалось получить список версий"
    rm -rf "$work"
    return 1
  fi
  [[ -s "$listing" ]] || echo '{}' > "$listing"
  jq -c --arg p "$prefix" '[((.Versions // [])[], (.DeleteMarkers // [])[]) | select(.Key | startswith($p)) | {Key: .Key, VersionId: .VersionId}]' \
    "$listing" > "$items"
  nver=$(jq --arg p "$prefix" '[(.Versions // [])[] | select(.Key | startswith($p))] | length' "$listing")
  ndm=$(jq --arg p "$prefix" '[(.DeleteMarkers // [])[] | select(.Key | startswith($p))] | length' "$listing")
  bytes=$(jq --arg p "$prefix" '[(.Versions // [])[] | select(.Key | startswith($p)) | .Size] | add // 0' "$listing")
  gb=$(awk -v b="$bytes" 'BEGIN { printf "%.2f", b / 1073741824 }')
  if [[ "$dry" == "true" ]]; then
    echo "  ${prefix}: версий ${nver}, маркеров удаления ${ndm}, ${gb} ГБ (проба, ничего не удалено)"
    rm -rf "$work"
    return 0
  fi
  jq -c --argjson n "$BATCH" '[range(0; length; $n) as $i | .[$i:$i+$n]] | .[]' "$items" > "$batches"
  while IFS= read -r batch; do
    printf '{"Objects":%s,"Quiet":true}' "$batch" > "$work/req.json"
    if resp=$(s3api delete-objects --bucket "$PARTNERS_BUCKET" --delete "file://$work/req.json" --output json 2> "$work/err.txt"); then
      [[ -n "$resp" ]] || resp='{}'
      nerr=$(jq '(.Errors // []) | length' <<< "$resp")
      if [[ "$nerr" -gt 0 ]]; then
        failed=$((failed + nerr))
      else
        deleted=$((deleted + $(jq 'length' <<< "$batch")))
      fi
    else
      failed=$((failed + $(jq 'length' <<< "$batch")))
    fi
  done < "$batches"
  echo "  ${prefix}: удалено ${deleted} из $((nver + ndm)) (версий ${nver}, маркеров ${ndm}), размер версий ${gb} ГБ, ошибок ${failed}"
  rm -rf "$work"
  [[ "$failed" -eq 0 ]]
}

main() {
  : "${PARTNERS_BUCKET:?Не задан PARTNERS_BUCKET}"
  local keep="${KEEP:-2}" dry="${DRY_RUN:-false}" all prune ndirs nprune bad=0 d note=""
  [[ "$keep" =~ ^[0-9]+$ && "$keep" -ge 1 ]] || { echo "KEEP должно быть целым числом от 1"; return 2; }
  [[ "$dry" == "true" || "$dry" == "false" ]] || { echo "DRY_RUN: true или false"; return 2; }
  [[ "$dry" == "true" ]] && note=" (проба)"
  # Яндекс Object Storage не принимает новые контрольные суммы AWS CLI по умолчанию
  export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
  all=$(list_backup_dirs)
  ndirs=$({ printf '%s\n' "$all" | grep -cE "$BACKUP_DIR_RE"; } || true)
  prune=$(printf '%s\n' "$all" | select_prune_dirs "$keep")
  nprune=$({ printf '%s\n' "$prune" | grep -c .; } || true)
  echo "Копий с меткой времени: ${ndirs}, оставляем новейших: ${keep}, к удалению: ${nprune}${note}"
  while IFS= read -r d; do
    [[ -n "$d" ]] || continue
    prune_dir "$d" "$dry" || bad=$((bad + 1))
  done <<< "$prune"
  [[ "$bad" -eq 0 ]] || { echo "Папок с ошибками: ${bad}"; return 1; }
  echo "PRUNE_OK"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
