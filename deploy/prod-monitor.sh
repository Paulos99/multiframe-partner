#!/usr/bin/env bash
# Проверка рабочего сервиса на самой ВМ прода. Запускается из crontab пользователя deploy каждые 30 минут
# (ставится при выкладке: deploy/install-prod-monitor.sh).
#
# 1. https://partner.stp-multiframe.ru/cabinet-api/health (200 и "ok":true) и /cabinet/version.json (200 и есть "id").
#    До 3 попыток с паузой. Если все неудачные — одно сообщение «не отвечает» сразу. Когда снова отвечает — одно «снова работает».
# 2. Журнал nginx контейнера web (docker logs): больше 10 ответов 5xx за любые 5 минут с прошлой проверки —
#    одно сообщение о всплеске ошибок; когда всплеска нет — одно «ошибок больше нет».
# Пока состояние не меняется, повторов нет. Состояние — файл на ВМ вне репозитория.
# Telegram — только через scripts/telegram-alert.sh (sendMessage).
#
# Переменные (для тестов можно переопределить):
#   MONITOR_DIR   каталог состояния и настроек (по умолчанию /opt/multiframe-cabinet/.monitor)
#   MONITOR_BASE  адрес сайта; MONITOR_WEB_CONTAINER имя контейнера web; MONITOR_NOW время (epoch)
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MONITOR_DIR="${MONITOR_DIR:-/opt/multiframe-cabinet/.monitor}"
BASE="${MONITOR_BASE:-https://partner.stp-multiframe.ru}"
WEB_CONTAINER="${MONITOR_WEB_CONTAINER:-multiframe-cabinet-web-1}"
# Копия проверки может лежать в .monitor/ на ВМ (вне git, переживает откат на старую метку).
if [[ -z "${TELEGRAM_ALERT_SCRIPT:-}" && -f "$(dirname "${BASH_SOURCE[0]}")/telegram-alert.sh" ]]; then
  TG="$(dirname "${BASH_SOURCE[0]}")/telegram-alert.sh"
else
  TG="${TELEGRAM_ALERT_SCRIPT:-$ROOT/scripts/telegram-alert.sh}"
fi
ATTEMPTS=3
RETRY_SLEEP="${MONITOR_RETRY_SLEEP:-10}"
ERR_WINDOW=300
ERR_THRESHOLD=10

if [[ "${1:-}" != "--max-5xx" ]]; then
  mkdir -p "$MONITOR_DIR" && chmod 700 "$MONITOR_DIR"
  exec 9>"$MONITOR_DIR/lock"
  flock -n 9 || { echo "prod-monitor: уже запущен"; exit 0; }

  # Секреты Telegram: файл с правами 600, кладёт выкладка.
  if [[ -f "$MONITOR_DIR/telegram.env" ]]; then
    set -a
    # shellcheck disable=SC1091
    . "$MONITOR_DIR/telegram.env"
    set +a
  fi

fi

NOW="${MONITOR_NOW:-$(date +%s)}"
STATE="$MONITOR_DIR/state"

msk_hm() { TZ=Europe/Moscow date -d "@$1" +%H:%M; }
duration_ru() {
  local m=$(( ($1 + 30) / 60 ))
  if (( m < 60 )); then echo "~${m} мин"; else echo "~$(( m / 60 )) ч $(( m % 60 )) мин"; fi
}

# состояние: key=value
declare -A S=()
load_state() {
  S=([site]=up [down_since]=0 [errors]=ok [last_run]=0)
  [[ -f "$STATE" ]] || return 0
  local k v
  while IFS='=' read -r k v; do [[ -n "$k" ]] && S[$k]="$v"; done < "$STATE"
}
save_state() {
  local tmp="$STATE.tmp"
  { for k in site down_since errors last_run; do echo "$k=${S[$k]}"; done; } > "$tmp"
  mv -f "$tmp" "$STATE"
}

send() {
  if bash "$TG" "$1" >/dev/null 2>&1; then echo "prod-monitor: сообщение отправлено"; return 0; fi
  echo "prod-monitor: сообщение НЕ отправлено"
  return 1
}

# --- 1. доступность ---
check_once() {
  local h v
  h=$(curl -sS --max-time 10 -w '\n%{http_code}' "$BASE/cabinet-api/health" 2>/dev/null) || return 1
  [[ "${h##*$'\n'}" == 200 ]] || return 1
  [[ "$h" == *'"ok":true'* ]] || return 1
  v=$(curl -sS --max-time 10 -w '\n%{http_code}' "$BASE/cabinet/version.json" 2>/dev/null) || return 1
  [[ "${v##*$'\n'}" == 200 ]] || return 1
  [[ "$v" == *'"id":"'* ]] || return 1
  return 0
}
check_site() {
  local i
  for (( i = 1; i <= ATTEMPTS; i++ )); do
    check_once && return 0
    (( i < ATTEMPTS )) && sleep "$RETRY_SLEEP"
  done
  return 1
}

# --- 2. всплеск 5xx ---
# Вход: строки журнала nginx. Печатает наибольшее число ответов 5xx в окне 5 минут (по времени запроса).
max_5xx_in_window() {
  # разбор времени без mktime (в mawk его нет): секунды от начала суток UTC плюс дата
  awk -v win="$ERR_WINDOW" '
    BEGIN { split("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec", mn, " "); for (i = 1; i <= 12; i++) mon[mn[i]] = i
            mdays[1]=31; mdays[2]=28; mdays[3]=31; mdays[4]=30; mdays[5]=31; mdays[6]=30; mdays[7]=31; mdays[8]=31; mdays[9]=30; mdays[10]=31; mdays[11]=30; mdays[12]=31 }
    function days_from_civil(y, m, d,   yy, era, yoe, doy, doe) {
      yy = y - (m <= 2 ? 1 : 0); era = int(yy / 400); yoe = yy - era * 400
      doy = int((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1; doe = yoe * 365 + int(yoe / 4) - int(yoe / 100) + doy
      return era * 146097 + doe - 719468
    }
    {
      if (!match($0, /\[[0-9][0-9]\/[A-Za-z][A-Za-z][A-Za-z]\/[0-9][0-9][0-9][0-9]:[0-9][0-9]:[0-9][0-9]:[0-9][0-9] [+-][0-9][0-9][0-9][0-9]\]/)) next
      t = substr($0, RSTART + 1, RLENGTH - 2)
      if (!match($0, /" [0-9][0-9][0-9] /)) next
      st = substr($0, RSTART + 2, 3)
      if (substr(st, 1, 1) != "5") next
      d = substr(t, 1, 2) + 0; m = mon[substr(t, 4, 3)]; y = substr(t, 8, 4) + 0
      H = substr(t, 13, 2) + 0; M = substr(t, 16, 2) + 0; Sc = substr(t, 19, 2) + 0
      off = (substr(t, 23, 2) * 3600 + substr(t, 25, 2) * 60) * (substr(t, 22, 1) == "-" ? -1 : 1)
      e = days_from_civil(y, m, d) * 86400 + H * 3600 + M * 60 + Sc - off
      a[++n] = e
    }
    END {
      best = 0
      for (i = 1; i <= n; i++) { c = 0; for (j = i; j <= n && a[j] - a[i] < win; j++) c++; if (c > best) best = c }
      print best + 0
    }'
}

count_5xx() {
  local since="$1"
  command -v docker >/dev/null 2>&1 || { echo "na"; return; }
  docker logs --since "$since" "$WEB_CONTAINER" 2>&1 | max_5xx_in_window
}

main() {
  load_state
  local site_ok=0 peak since

  if check_site; then site_ok=1; fi

  if (( site_ok )); then
    if [[ "${S[site]}" == down ]]; then
      local dur=""
      (( S[down_since] > 0 )) && dur=" Не было $(duration_ru $(( NOW - S[down_since] )))."
      if send "🟢 Кабинет снова работает.${dur}"; then S[site]=up; S[down_since]=0; fi
    else
      S[site]=up
    fi
  else
    if [[ "${S[site]}" != down ]]; then
      if send "🔴 Кабинет партнёра не отвечает (partner.stp-multiframe.ru). Проверка в $(msk_hm "$NOW") МСК."; then
        S[site]=down; S[down_since]=$NOW
      fi
    fi
  fi

  # окно: с прошлой проверки (но не больше 2 часов и не меньше 5 минут)
  since=$(( NOW - ERR_WINDOW ))
  if (( S[last_run] > 0 && S[last_run] < since )); then since=${S[last_run]}; fi
  (( NOW - since > 7200 )) && since=$(( NOW - 7200 ))
  peak=$(count_5xx "$since")
  if [[ "$peak" =~ ^[0-9]+$ ]]; then
    if (( peak > ERR_THRESHOLD )); then
      if [[ "${S[errors]}" != spike ]]; then
        if send "🟠 Кабинет партнёра сыплет ошибками: ${peak} ответов 5xx за 5 минут. Проверка в $(msk_hm "$NOW") МСК."; then S[errors]=spike; fi
      fi
    else
      if [[ "${S[errors]}" == spike ]]; then
        if send "🟢 Ошибок 5xx в кабинете больше нет. Проверка в $(msk_hm "$NOW") МСК."; then S[errors]=ok; fi
      fi
    fi
  else
    echo "prod-monitor: журнал web недоступен, всплеск ошибок не проверялся"
  fi

  S[last_run]=$NOW
  save_state
  # отметка живости для сторожа в GitHub Actions
  echo "$NOW" > "$MONITOR_DIR/heartbeat"
  echo "prod-monitor: $(msk_hm "$NOW") МСК, сайт=$([[ $site_ok == 1 ]] && echo ok || echo fail), 5xx-пик=${peak}, состояние=${S[site]}/${S[errors]}"
}

if [[ "${1:-}" == "--max-5xx" ]]; then max_5xx_in_window; else main; fi
