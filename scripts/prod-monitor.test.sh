#!/usr/bin/env bash
# Проверка оповещений на подделках curl, docker и Telegram: никакой сети и настоящего бота.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
FAILS=0
ok() { echo "ok   - $1"; }
bad() { echo "FAIL - $1"; FAILS=$((FAILS + 1)); }
eq() { if [[ "$2" == "$3" ]]; then ok "$1"; else bad "$1 (ждали «$3», получили «$2»)"; fi; }

mkdir -p "$TMP/bin" "$TMP/fx"
export FX="$TMP/fx"
# curl: сайт отвечает по файлу $FX/site (ok|fail); Telegram пишет текст сообщения в $FX/sent.log
cat > "$TMP/bin/curl" <<'MOCK'
#!/usr/bin/env bash
args="$*"
if [[ "$args" == *"-K -"* ]]; then
  cfg=$(cat)
  echo "$cfg" >> "$FX/tg-calls.log"
  text=""; prev=""
  for a in "$@"; do [[ "$prev" == "--data-urlencode" && "$a" == text=* ]] && text="${a#text=}"; prev="$a"; done
  [[ "${TG_FAIL:-0}" == 1 ]] && { echo 500; exit 0; }
  echo "$text" >> "$FX/sent.log"
  echo '{"ok":true}' > "$(for a in "$@"; do :; done; echo /dev/null)"
  # записать тело ответа
  prev=""; for a in "$@"; do [[ "$prev" == "-o" ]] && echo '{"ok":true}' > "$a"; prev="$a"; done
  echo 200; exit 0
fi
if [[ "$args" == *"-o /dev/null"* ]]; then [[ $(cat "$FX/site") == ok ]] && echo 200 || echo 503; exit 0; fi
url="${@: -1}"
if [[ $(cat "$FX/site") == ok ]]; then
  if [[ "$url" == *health* ]]; then printf '{"ok":true}\n200'; else printf '{"id":"v1.3.7"}\n200'; fi
else
  printf '\n503'
fi
MOCK
cat > "$TMP/bin/docker" <<'MOCK'
#!/usr/bin/env bash
cat "$FX/weblog" 2>/dev/null || true
MOCK
chmod +x "$TMP/bin/curl" "$TMP/bin/docker"
export PATH="$TMP/bin:$PATH"
export TELEGRAM_ALERT_BOT_TOKEN='123:abc' TELEGRAM_ALERT_CHAT_ID=42 TELEGRAM_RETRY_SLEEP=0 MONITOR_RETRY_SLEEP=0

sent() { if [[ -f "$FX/sent.log" ]]; then cat "$FX/sent.log"; fi; }
nsent() { sent | grep -cEv "^$|^[^🔴🟢🟠]" || true; }
reset_sent() { rm -f "$FX/sent.log"; }

echo ok > "$FX/site"; : > "$FX/weblog"

# --- telegram-alert.sh ---
rm -f "$FX/tg-calls.log"
bash "$HERE/telegram-alert.sh" "🟢 привет" >/dev/null; eq "telegram: отправлено" "$(nsent)" "1"
eq "telegram: только sendMessage" "$(grep -c '/sendMessage' "$FX/tg-calls.log")" "1"
TELEGRAM_ALERT_BOT_TOKEN='' bash "$HERE/telegram-alert.sh" x >/dev/null 2>&1; eq "telegram: без токена код 3" "$?" "3"
TG_FAIL=1 bash "$HERE/telegram-alert.sh" x >/dev/null 2>&1; eq "telegram: ошибка сервера код 1" "$?" "1"
bash "$HERE/telegram-alert.sh" "   " >/dev/null 2>&1; eq "telegram: пустой текст код 2" "$?" "2"
reset_sent

# --- prod-monitor.sh ---
export MONITOR_DIR="$TMP/mon"
M="$ROOT/deploy/prod-monitor.sh"
T=1797220000
MONITOR_NOW=$T bash "$M" >/dev/null; eq "монитор: всё хорошо, тишина" "$(nsent)" "0"
[[ -f "$MONITOR_DIR/heartbeat" ]] && ok "монитор: отметка живости" || bad "монитор: отметка живости"

echo fail > "$FX/site"
MONITOR_NOW=$((T+1800)) bash "$M" >/dev/null
eq "монитор: падение — одно сообщение сразу" "$(nsent)" "1"
sent | grep -q '^🔴 Кабинет партнёра не отвечает (partner.stp-multiframe.ru). Проверка в [0-9][0-9]:[0-9][0-9] МСК\.$' && ok "монитор: текст падения" || bad "монитор: текст падения: $(sent)"
MONITOR_NOW=$((T+3600)) bash "$M" >/dev/null
eq "монитор: простой продолжается — без повтора" "$(nsent)" "1"
echo ok > "$FX/site"
MONITOR_NOW=$((T+5400)) bash "$M" >/dev/null
eq "монитор: восстановление — одно сообщение" "$(nsent)" "2"
sent | tail -1 | grep -q '^🟢 Кабинет снова работает. Не было ~1 ч 0 мин\.$' && ok "монитор: текст восстановления" || bad "монитор: текст восстановления: $(sent | tail -1)"
MONITOR_NOW=$((T+7200)) bash "$M" >/dev/null
eq "монитор: после восстановления без повтора" "$(nsent)" "2"

# одиночный сбой: первая попытка падает, вторая проходит
cat > "$TMP/bin/curl" <<'MOCK'
#!/usr/bin/env bash
args="$*"
if [[ "$args" == *"-K -"* ]]; then
  cat >/dev/null; text=""; prev=""; for a in "$@"; do [[ "$prev" == "--data-urlencode" && "$a" == text=* ]] && text="${a#text=}"; prev="$a"; done
  echo "$text" >> "$FX/sent.log"
  prev=""; for a in "$@"; do [[ "$prev" == "-o" ]] && echo '{"ok":true}' > "$a"; prev="$a"; done
  echo 200; exit 0
fi
n=$(( $(cat "$FX/calls" 2>/dev/null || echo 0) + 1 )); echo $n > "$FX/calls"
if (( n <= 1 )); then printf '\n503'; exit 0; fi
printf '{"ok":true,"id":"v1"}\n200'
MOCK
rm -f "$FX/calls"
MONITOR_NOW=$((T+9000)) bash "$M" >/dev/null
eq "монитор: одиночный сбой внутри проверки не считается падением" "$(nsent)" "2"

# отправка не удалась: состояние не меняется, в следующий раз повторим
echo fail > "$FX/site"
cat > "$TMP/bin/curl" <<'MOCK'
#!/usr/bin/env bash
args="$*"
if [[ "$args" == *"-K -"* ]]; then
  cat >/dev/null; text=""; prev=""; for a in "$@"; do [[ "$prev" == "--data-urlencode" && "$a" == text=* ]] && text="${a#text=}"; prev="$a"; done
  if [[ "${TG_FAIL:-0}" == 1 ]]; then echo 500; exit 0; fi
  echo "$text" >> "$FX/sent.log"
  prev=""; for a in "$@"; do [[ "$prev" == "-o" ]] && echo '{"ok":true}' > "$a"; prev="$a"; done
  echo 200; exit 0
fi
if [[ $(cat "$FX/site") == ok ]]; then printf '{"ok":true,"id":"v1"}\n200'; else printf '\n503'; fi
MOCK
TG_FAIL=1 MONITOR_NOW=$((T+10800)) bash "$M" >/dev/null
eq "монитор: Telegram недоступен — сообщение не ушло" "$(nsent)" "2"
MONITOR_NOW=$((T+12600)) bash "$M" >/dev/null
eq "монитор: следующая проверка досылает о падении" "$(nsent)" "3"
echo ok > "$FX/site"
MONITOR_NOW=$((T+14400)) bash "$M" >/dev/null
reset_sent

# --- 5xx ---
line() { echo "1.2.3.4 - - [$1] \"GET /cabinet-api/x HTTP/1.1\" $2 10 \"-\" \"-\" \"-\""; }
{
  for i in $(seq 1 11); do line "14/Dec/2026:06:2$((i % 5)):10 +0000" 500; done
  for i in $(seq 1 20); do line "14/Dec/2026:06:10:10 +0000" 200; done
} > "$FX/weblog"
eq "5xx: 11 ошибок за 5 минут" "$(bash "$M" --max-5xx < "$FX/weblog")" "11"
{
  for i in $(seq 1 6); do line "14/Dec/2026:06:20:10 +0000" 502; done
  for i in $(seq 1 6); do line "14/Dec/2026:06:29:10 +0000" 502; done
} > "$FX/weblog"
eq "5xx: 12 ошибок, но разнесены больше 5 минут" "$(bash "$M" --max-5xx < "$FX/weblog")" "6"
{
  for i in $(seq 1 10); do line "14/Dec/2026:06:20:10 +0000" 500; done
} > "$FX/weblog"
MONITOR_NOW=$((T+16200)) bash "$M" >/dev/null
eq "5xx: ровно 10 — не всплеск" "$(nsent)" "0"
{
  for i in $(seq 1 11); do line "14/Dec/2026:06:20:10 +0000" 500; done
} > "$FX/weblog"
MONITOR_NOW=$((T+18000)) bash "$M" >/dev/null
MONITOR_NOW=$((T+19800)) bash "$M" >/dev/null
eq "5xx: всплеск — одно сообщение без повтора" "$(nsent)" "1"
sent | grep -q '^🟠 Кабинет партнёра сыплет ошибками: 11 ответов 5xx за 5 минут' && ok "5xx: текст" || bad "5xx: текст: $(sent)"
: > "$FX/weblog"
MONITOR_NOW=$((T+21600)) bash "$M" >/dev/null
MONITOR_NOW=$((T+23400)) bash "$M" >/dev/null
eq "5xx: ошибок нет — одно сообщение о конце" "$(nsent)" "2"

# секреты не в журнале
MONITOR_NOW=$((T+25200)) bash "$M" > "$TMP/out" 2>&1
grep -q "123:abc" "$TMP/out" && bad "токен попал в вывод" || ok "токен не в выводе"

# запрещённые методы бота
if grep -nE 'getUpdates|setWebhook|deleteWebhook' "$HERE/telegram-alert.sh" "$M" "$HERE/monitor-watchdog.sh" "$HERE/storage-watch.sh" | grep -v '^[^:]*:[0-9]*:#' ; then
  bad "есть вызов запрещённого метода"
else ok "нет getUpdates/setWebhook/deleteWebhook"; fi

# --- watchdog ---
reset_sent
export STATE_DIR="$TMP/wd"
W="$HERE/monitor-watchdog.sh"
export WATCHDOG_RETRY_SLEEP=0
WATCHDOG_SSH_CMD="echo NOT_INSTALLED" MONITOR_NOW=$T bash "$W" >/dev/null
eq "сторож: не установлено — тишина" "$(nsent)" "0"
WATCHDOG_SSH_CMD="echo $((T - 600))" MONITOR_NOW=$T bash "$W" >/dev/null
eq "сторож: свежая отметка — тишина" "$(nsent)" "0"
WATCHDOG_SSH_CMD="echo $((T - 6000))" MONITOR_NOW=$T bash "$W" >/dev/null
WATCHDOG_SSH_CMD="echo $((T - 8000))" MONITOR_NOW=$T bash "$W" >/dev/null
eq "сторож: молчит — одно сообщение" "$(nsent)" "1"
WATCHDOG_SSH_CMD="false" MONITOR_NOW=$T bash "$W" >/dev/null
eq "сторож: SSH не удался, уже сообщено — без повтора" "$(nsent)" "1"
WATCHDOG_SSH_CMD="echo $((T - 60))" MONITOR_NOW=$T bash "$W" >/dev/null
WATCHDOG_SSH_CMD="echo $((T - 60))" MONITOR_NOW=$T bash "$W" >/dev/null
eq "сторож: снова жива — одно сообщение" "$(nsent)" "2"
reset_sent

# --- storage ---
S="$HERE/storage-watch.sh"
export STATE_FILE="$TMP/sw/state"
jq -n '{Versions:[{Size:10737418240}]}' > "$FX/small.json"
jq -n '{Versions:[{Size:40000000000}], DeleteMarkers:[{Key:"x"}]}' > "$FX/big.json"
VERSIONS_JSON="$FX/small.json" TODAY=2026-12-14 bash "$S" >/dev/null
eq "хранилище: в норме — тишина" "$(nsent)" "0"
VERSIONS_JSON="$FX/big.json" TODAY=2026-12-14 bash "$S" >/dev/null
VERSIONS_JSON="$FX/big.json" TODAY=2026-12-14 bash "$S" >/dev/null
eq "хранилище: больше 70% — одно за день" "$(nsent)" "1"
sent | grep -q '^🟠 В хранилище кабинета занято 74.5%' && ok "хранилище: текст" || bad "хранилище: текст: $(sent)"
VERSIONS_JSON="$FX/big.json" TODAY=2026-12-15 bash "$S" >/dev/null
eq "хранилище: на следующий день ещё раз" "$(nsent)" "2"
VERSIONS_JSON="$FX/small.json" TODAY=2026-12-16 bash "$S" >/dev/null
VERSIONS_JSON="$FX/small.json" TODAY=2026-12-17 bash "$S" >/dev/null
eq "хранилище: снова в норме — одно сообщение" "$(nsent)" "3"
reset_sent

# --- установка ---
export MONITOR_ROOT="$TMP/root" MONITOR_DIR="$TMP/root/.monitor" MONITOR_SRC="$ROOT"
mkdir -p "$MONITOR_ROOT"
cat > "$TMP/bin/crontab" <<'MOCK'
#!/usr/bin/env bash
if [[ "${1:-}" == "-l" ]]; then cat "$FX/cron" 2>/dev/null || exit 1; else cat > "$FX/cron"; fi
MOCK
chmod +x "$TMP/bin/crontab"
echo "0 3 * * * echo other" > "$FX/cron"
echo ok > "$FX/site"
printf '123:abc\n42\n' | bash "$ROOT/deploy/install-prod-monitor.sh" > "$TMP/inst" 2>&1
eq "установка: одна строка crontab" "$(grep -c multiframe-prod-monitor "$FX/cron")" "1"
grep -q '^\*/30 ' "$FX/cron" && ok "установка: каждые 30 минут" || bad "установка: расписание"
grep -q 'echo other' "$FX/cron" && ok "установка: чужие строки crontab целы" || bad "установка: чужие строки"
eq "установка: права настроек 600" "$(stat -c %a "$MONITOR_DIR/telegram.env")" "600"
bash "$ROOT/deploy/install-prod-monitor.sh" < /dev/null > /dev/null 2>&1
eq "установка: повтор не дублирует строку" "$(grep -c multiframe-prod-monitor "$FX/cron")" "1"
[[ -s "$MONITOR_DIR/telegram.env" ]] && ok "установка: без секретов настройки остаются" || bad "установка: настройки пропали"
grep -q '123:abc' "$TMP/inst" && bad "установка: токен в выводе" || ok "установка: токен не в выводе"

if (( FAILS )); then echo "ПРОВАЛЕНО: $FAILS"; exit 1; fi
echo "ВСЕ ПРОВЕРКИ ПРОШЛИ"
