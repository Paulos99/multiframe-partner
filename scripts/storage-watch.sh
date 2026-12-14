#!/usr/bin/env bash
# Ежедневная проверка места в хранилище прода: считает scripts/storage-usage.sh и решает, слать ли сообщение.
#   занято больше 70% и сегодня ещё не предупреждали -> предупреждение (не чаще раза в сутки);
#   место снова 70% или меньше после предупреждения -> одно сообщение «снова в норме».
# Состояние (дата последнего предупреждения и флаг) — файл STATE_FILE, workflow хранит его в кэше Actions.
# Переменные: STATE_FILE (по умолчанию .storage-watch/state), TODAY (ГГГГ-ММ-ДД по МСК, для тестов), остальные — как у storage-usage.sh.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_FILE="${STATE_FILE:-.storage-watch/state}"
TODAY="${TODAY:-$(TZ=Europe/Moscow date +%F)}"
TG="${TELEGRAM_ALERT_SCRIPT:-$HERE/telegram-alert.sh}"

mkdir -p "$(dirname "$STATE_FILE")"
out=$(bash "$HERE/storage-usage.sh")
echo "$out"
LEVEL=$(sed -n 's/^LEVEL=//p' <<< "$out")
PERCENT=$(sed -n 's/^PERCENT=//p' <<< "$out")
HUMAN=$(tail -n1 <<< "$out" | sed 's/Занято //')

warned=0; last_day=""
if [[ -f "$STATE_FILE" ]]; then
  warned=$(sed -n 's/^warned=//p' "$STATE_FILE"); last_day=$(sed -n 's/^last_day=//p' "$STATE_FILE")
fi
[[ "$warned" == 1 ]] || warned=0

send() { bash "$TG" "$1"; }

if [[ "$LEVEL" == warn ]]; then
  if [[ "$last_day" != "$TODAY" ]]; then
    send "🟠 В хранилище кабинета занято ${PERCENT}%: ${HUMAN}. Порог 70%." && { warned=1; last_day="$TODAY"; }
  else
    echo "storage-watch: сегодня уже предупреждали, повтор не шлём"
  fi
elif [[ "$warned" == 1 ]]; then
  send "🟢 Место в хранилище кабинета снова в норме: ${HUMAN}." && warned=0
else
  echo "storage-watch: место в норме, сообщение не нужно"
fi
printf 'warned=%s\nlast_day=%s\n' "$warned" "$last_day" > "$STATE_FILE"
