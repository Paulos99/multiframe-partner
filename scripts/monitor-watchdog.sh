#!/usr/bin/env bash
# Сторож проверки прода (запускается в GitHub Actions раз в час).
# По SSH читает отметку живости /opt/multiframe-cabinet/.monitor/heartbeat (epoch, пишет deploy/prod-monitor.sh)
# и снаружи проверяет /cabinet-api/health. Ничего на ВМ не меняет.
# Состояние: STATE_FILE (ok|silent). Одно сообщение при переходе в «молчит», одно при возврате.
# Переменные: TARGET, SSH_KEY, KNOWN_HOSTS (если задан SSH_KEY, ключ кладётся в ~/.ssh), STATE_DIR,
#   MAX_AGE (сек, по умолчанию 4500 = 75 минут), MONITOR_NOW, WATCHDOG_SSH_CMD (подмена ssh для тестов).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TG="${TELEGRAM_ALERT_SCRIPT:-$HERE/telegram-alert.sh}"
STATE_DIR="${STATE_DIR:-.watchdog}"
MAX_AGE="${MAX_AGE:-4500}"
BASE="${MONITOR_BASE:-https://partner.stp-multiframe.ru}"
NOW="${MONITOR_NOW:-$(date +%s)}"
mkdir -p "$STATE_DIR"
STATE_FILE="$STATE_DIR/state"
prev=$(cat "$STATE_FILE" 2>/dev/null || echo ok)

if [[ -n "${SSH_KEY:-}" ]]; then
  install -m 700 -d ~/.ssh
  printf '%s\n' "$SSH_KEY" > ~/.ssh/id_ed25519; chmod 600 ~/.ssh/id_ed25519
  printf '%s\n' "${KNOWN_HOSTS:-}" > ~/.ssh/known_hosts; chmod 600 ~/.ssh/known_hosts
fi

remote_hb() {
  if [[ -n "${WATCHDOG_SSH_CMD:-}" ]]; then $WATCHDOG_SSH_CMD; return; fi
  ssh -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=20 "$TARGET" \
    'f=/opt/multiframe-cabinet/.monitor/heartbeat; if [ -f "$f" ]; then cat "$f"; else echo NOT_INSTALLED; fi'
}

msk() { TZ=Europe/Moscow date -d "@$1" '+%d.%m %H:%M'; }
send() { bash "$TG" "$1"; }

hb=""; ssh_ok=0
for _ in 1 2 3; do
  if hb=$(remote_hb 2>/dev/null); then ssh_ok=1; break; fi
  sleep "${WATCHDOG_RETRY_SLEEP:-10}"
done
hb=$(printf '%s' "$hb" | tr -d '[:space:]')

site=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$BASE/cabinet-api/health" 2>/dev/null || echo 000)

status=ok; reason=""
if (( ! ssh_ok )); then
  status=silent; reason="не удалось зайти на сервер"
elif [[ "$hb" == NOT_INSTALLED || -z "$hb" ]]; then
  echo "watchdog: проверка на ВМ ещё не установлена, молчим"
  status=not_installed
elif [[ "$hb" =~ ^[0-9]+$ ]]; then
  age=$(( NOW - hb ))
  if (( age > MAX_AGE )); then status=silent; reason="последняя проверка была в $(msk "$hb") МСК"; fi
else
  status=silent; reason="отметка живости не читается"
fi

next="$prev"
if [[ "$status" == silent ]]; then
  if [[ "$prev" != silent ]]; then
    extra=""; [[ "$site" != 200 ]] && extra=" Сайт тоже не отвечает (код $site)."
    send "🔴 Проверка кабинета на сервере молчит: ${reason}.${extra}" && next=silent
  else
    echo "watchdog: всё ещё молчит, повтор не шлём"
  fi
elif [[ "$status" == ok ]]; then
  if [[ "$prev" == silent ]]; then
    send "🟢 Проверка кабинета на сервере снова работает. Сейчас $(TZ=Europe/Moscow date -d "@$NOW" +%H:%M) МСК." && next=ok
  fi
fi
echo "$next" > "$STATE_FILE"
echo "watchdog: статус=$status, сайт=$site, состояние=$next"
