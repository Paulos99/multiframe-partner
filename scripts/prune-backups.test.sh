#!/usr/bin/env bash
# Проверка логики чистки копий на подделке aws: никакой сети и настоящих бакетов.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
FAILS=0
ok() { echo "ok   - $1"; }
bad() { echo "FAIL - $1"; FAILS=$((FAILS + 1)); }
eq() { if [[ "$2" == "$3" ]]; then ok "$1"; else bad "$1 (ждали «$3», получили «$2»)"; fi; }

# --- 1. выбор папок (чистая функция) ---
# shellcheck disable=SC1091
source "$HERE/prune-backups.sh"
LISTING='_backups/20261109T100000Z-v1.2.0/
_backups/20261130T102343Z-v1.3.0/
_backups/20261212T063538Z-v1.3.6/
_backups/20261212T120000Z-v1.3.7/
_backups/20261212T121500Z-v1.3.7/
_backups/materials-latest/
_backups/platform-v2.2026-12-08T1459-before-ilya.json
other/20200101T000000Z-v0.0.1/
None'
eq "оставляем 2: удаляем 3 старые" "$(printf '%s\n' "$LISTING" | select_prune_dirs 2 | tr '\n' ' ')" "_backups/20261109T100000Z-v1.2.0/ _backups/20261130T102343Z-v1.3.0/ _backups/20261212T063538Z-v1.3.6/ "
eq "оставляем 5: ничего" "$(printf '%s\n' "$LISTING" | select_prune_dirs 5)" ""
eq "оставляем 1: 4 папки" "$(printf '%s\n' "$LISTING" | select_prune_dirs 1 | wc -l | tr -d ' ')" "4"
eq "пустой список" "$(printf 'None\n' | select_prune_dirs 2)" ""
eq "materials-latest и одиночный файл не выбираются" "$(printf '%s\n' "$LISTING" | select_prune_dirs 1 | grep -cE 'materials-latest|json|other/' || true)" "0"

# --- 2. полный прогон на поддельном aws ---
mkdir -p "$TMP/bin" "$TMP/fx"
cat > "$TMP/bin/aws" <<'MOCK'
#!/usr/bin/env bash
# подделка: пишет вызовы в журнал, список версий отдаёт из файлов-образцов
args="$*"
echo "$args" >> "$FX/calls.log"
if [[ "$args" == *"list-object-versions"* && "$args" == *"--delimiter"* ]]; then
  cat "$FX/prefixes.txt"
elif [[ "$args" == *"list-object-versions"* ]]; then
  prefix=""; prev=""
  for a in "$@"; do [[ "$prev" == "--prefix" ]] && prefix="$a"; prev="$a"; done
  cat "$FX/$(printf '%s' "$prefix" | tr '/' '_').json"
elif [[ "$args" == *"delete-objects"* ]]; then
  for a in "$@"; do [[ "$a" == file://* ]] && f="${a#file://}"; done
  n=$(jq '.Objects | length' "$f")
  echo "$n $(jq -r '.Objects[0].Key' "$f" | cut -d/ -f1-2)" >> "$FX/deleted.log"
  [[ -n "${FAIL_BATCH:-}" ]] && echo '{"Errors":[{"Code":"AccessDenied","Key":"x"}]}' || echo '{}'
else
  echo "неожиданный вызов" >&2; exit 9
fi
MOCK
chmod +x "$TMP/bin/aws"
printf '_backups/20261109T100000Z-v1.2.0/\t_backups/20261130T102343Z-v1.3.0/\t_backups/20261212T120000Z-v1.3.7/\t_backups/20261212T130000Z-v1.3.7/\t_backups/materials-latest/\n' > "$TMP/fx/prefixes.txt"
# старая копия: 2500 версий + 3 маркера удаления + один чужой ключ вне префикса (не должен попасть в удаление)
jq -n '{Versions: ([range(0;2500) | {Key: ("_backups/20261109T100000Z-v1.2.0/partners/f\(.).json"), VersionId: "v\(.)", Size: 1048576}] + [{Key: "_backups/20261109T100000Z-v1.2.0X/stray", VersionId: "s", Size: 5}]),
        DeleteMarkers: [range(0;3) | {Key: ("_backups/20261109T100000Z-v1.2.0/partners/d\(.)"), VersionId: "m\(.)"}]}' > "$TMP/fx/_backups_20261109T100000Z-v1.2.0_.json"
jq -n '{Versions: [{Key: "_backups/20261130T102343Z-v1.3.0/partners/a", VersionId: "a1", Size: 2147483648}]}' > "$TMP/fx/_backups_20261130T102343Z-v1.3.0_.json"
export FX="$TMP/fx" PATH="$TMP/bin:$PATH" PARTNERS_BUCKET=fake-bucket AWS_ACCESS_KEY_ID=x AWS_SECRET_ACCESS_KEY=x

out=$(DRY_RUN=true bash "$HERE/prune-backups.sh")
eq "проба: ничего не удалено" "$(grep -c delete-objects "$TMP/fx/calls.log" || true)" "0"
eq "проба: итог" "$(grep -c PRUNE_OK <<< "$out")" "1"
eq "проба: считает 2 папки к удалению" "$(grep -c 'к удалению: 2' <<< "$out")" "1"
eq "проба: размер 2,44 ГБ" "$(grep -c '2.44 ГБ' <<< "$out")" "1"

: > "$TMP/fx/calls.log"
out=$(bash "$HERE/prune-backups.sh")
eq "прогон: 3 пачки по ≤1000 для старой папки + 1 для второй" "$(wc -l < "$TMP/fx/deleted.log" | tr -d ' ')" "4"
eq "прогон: размеры пачек" "$(cut -d' ' -f1 "$TMP/fx/deleted.log" | tr '\n' ' ')" "1000 1000 503 1 "
eq "прогон: чужой ключ вне префикса не удалялся" "$(grep -c 'v1.2.0X' "$TMP/fx/calls.log" || true)" "0"
eq "прогон: ключи не печатаются" "$(grep -c 'partners/f' <<< "$out" || true)" "0"
eq "прогон: итог" "$(grep -c PRUNE_OK <<< "$out")" "1"
eq "прогон: новые папки и materials-latest не запрашивались" "$(grep -cE '20261212|materials-latest' <(grep -v -- '--delimiter' "$TMP/fx/calls.log") || true)" "0"

# --- 3. ошибка удаления даёт ненулевой код ---
: > "$TMP/fx/deleted.log"
set +e
FAIL_BATCH=1 bash "$HERE/prune-backups.sh" > "$TMP/fail.out" 2>&1
code=$?
set -e
eq "ошибка удаления: код 1" "$code" "1"
eq "ошибка удаления: нет PRUNE_OK" "$(grep -c PRUNE_OK "$TMP/fail.out" || true)" "0"

# --- 4. защита от неверных входных данных ---
set +e
KEEP=0 bash "$HERE/prune-backups.sh" > /dev/null 2>&1; c1=$?
KEEP=abc bash "$HERE/prune-backups.sh" > /dev/null 2>&1; c2=$?
DRY_RUN=maybe bash "$HERE/prune-backups.sh" > /dev/null 2>&1; c3=$?
env -u PARTNERS_BUCKET bash "$HERE/prune-backups.sh" > /dev/null 2>&1; c4=$?
set -e
eq "KEEP=0 отклоняется" "$c1" "2"
eq "KEEP=abc отклоняется" "$c2" "2"
eq "DRY_RUN=maybe отклоняется" "$c3" "2"
eq "без бакета отказ" "$([[ $c4 -ne 0 ]] && echo yes)" "yes"

if [[ "$FAILS" -eq 0 ]]; then echo "ВСЕ ПРОВЕРКИ ПРОШЛИ"; else echo "Провалено: $FAILS"; exit 1; fi
