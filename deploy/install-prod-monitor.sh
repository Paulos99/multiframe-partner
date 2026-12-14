#!/usr/bin/env bash
# Ставит проверку прода на ВМ: каталог состояния, настройки Telegram (права 600) и строку в crontab пользователя deploy
# каждые 30 минут. Запускается выкладкой (Deploy production) по SSH; можно запустить и вручную на ВМ.
# Секреты читаются со stdin двумя строками: токен, затем chat_id. В вывод и аргументы они не попадают.
# Без stdin (или с пустыми строками) прежние настройки не трогаются.
# Системный systemd не используется: у пользователя deploy нет sudo без пароля, crontab свой доступен.
# Выкладка присылает этот скрипт и скрипты проверки по SSH из своей копии репозитория, поэтому метка выпуска не важна.
set -euo pipefail

ROOT="${MONITOR_ROOT:-/opt/multiframe-cabinet}"
MONITOR_DIR="${MONITOR_DIR:-$ROOT/.monitor}"
MARK="# multiframe-prod-monitor"
LINE="*/30 * * * * /bin/bash $MONITOR_DIR/prod-monitor.sh >> $MONITOR_DIR/monitor.log 2>&1 $MARK"

mkdir -p "$MONITOR_DIR"
chmod 700 "$MONITOR_DIR"

TOKEN=""; CHAT=""
if [[ ! -t 0 ]]; then
  IFS= read -r TOKEN || true
  IFS= read -r CHAT || true
fi
if [[ -n "$TOKEN" && -n "$CHAT" ]]; then
  umask 077
  tmp="$MONITOR_DIR/telegram.env.tmp"
  printf 'TELEGRAM_ALERT_BOT_TOKEN=%s\nTELEGRAM_ALERT_CHAT_ID=%s\n' "$TOKEN" "$CHAT" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$MONITOR_DIR/telegram.env"
  echo "install-prod-monitor: настройки Telegram записаны"
else
  echo "install-prod-monitor: настройки Telegram не переданы, оставляю как есть"
fi
unset TOKEN CHAT
if [[ ! -s "$MONITOR_DIR/telegram.env" ]]; then
  echo "install-prod-monitor: ВНИМАНИЕ: нет $MONITOR_DIR/telegram.env, сообщения уходить не будут"
fi

# Копии скриптов кладём в .monitor (вне git): release.sh переключает каталог на метку, а откат на старую метку
# не должен убирать проверку. SRC — каталог, откуда пришли файлы (по умолчанию сам репозиторий на ВМ).
SRC="${MONITOR_SRC:-$ROOT}"
if [[ -f "$SRC/deploy/prod-monitor.sh" && -f "$SRC/scripts/telegram-alert.sh" ]]; then
  install -m 755 "$SRC/deploy/prod-monitor.sh" "$MONITOR_DIR/prod-monitor.sh"
  install -m 755 "$SRC/scripts/telegram-alert.sh" "$MONITOR_DIR/telegram-alert.sh"
  echo "install-prod-monitor: скрипты скопированы в $MONITOR_DIR"
elif [[ ! -f "$MONITOR_DIR/prod-monitor.sh" ]]; then
  echo "install-prod-monitor: нет скриптов проверки, расписание не ставлю"
  exit 0
fi

if command -v crontab >/dev/null 2>&1; then
  cur="$(crontab -l 2>/dev/null || true)"
  new="$(printf '%s\n' "$cur" | grep -vF "$MARK" || true)"
  new="$(printf '%s\n%s\n' "$new" "$LINE" | sed '/^$/d')"
  if [[ "$new" != "$cur" ]]; then printf '%s\n' "$new" | crontab -; fi
  echo "install-prod-monitor: crontab: $(crontab -l 2>/dev/null | grep -cF "$MARK") строка проверки, каждые 30 минут"
else
  echo "install-prod-monitor: crontab не найден" >&2
  exit 1
fi

# первая проверка сразу, чтобы появилась отметка живости
bash "$MONITOR_DIR/prod-monitor.sh" || true
