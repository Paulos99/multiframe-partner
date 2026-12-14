#!/usr/bin/env bash
# Отправка оповещения Павлу в Telegram через AncyBot (@antsibot).
# Используется ТОЛЬКО метод sendMessage. getUpdates, setWebhook и deleteWebhook не вызываются никогда:
# на боте висит вебхук другого сервиса.
#
# Использование: scripts/telegram-alert.sh "текст сообщения"
#            или echo "текст" | scripts/telegram-alert.sh
# Переменные: TELEGRAM_ALERT_BOT_TOKEN, TELEGRAM_ALERT_CHAT_ID (обязательны),
#             TELEGRAM_API_BASE (для тестов, по умолчанию https://api.telegram.org).
# Токен не попадает в командную строку (передаётся curl через файл настроек на stdin) и в вывод.
set -euo pipefail

if [[ $# -ge 1 ]]; then TEXT="$1"; else TEXT="$(cat)"; fi
if [[ -z "${TEXT//[[:space:]]/}" ]]; then echo "telegram-alert: пустое сообщение" >&2; exit 2; fi
if [[ -z "${TELEGRAM_ALERT_BOT_TOKEN:-}" || -z "${TELEGRAM_ALERT_CHAT_ID:-}" ]]; then
  echo "telegram-alert: нет TELEGRAM_ALERT_BOT_TOKEN или TELEGRAM_ALERT_CHAT_ID" >&2
  exit 3
fi
if [[ ! "$TELEGRAM_ALERT_BOT_TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]+$ ]]; then
  echo "telegram-alert: токен странного формата" >&2
  exit 3
fi

BASE="${TELEGRAM_API_BASE:-https://api.telegram.org}"
RESP=$(mktemp)
trap 'rm -f "$RESP"' EXIT

for attempt in 1 2 3; do
  CODE=$(printf 'url = "%s/bot%s/sendMessage"\n' "$BASE" "$TELEGRAM_ALERT_BOT_TOKEN" | \
    curl -sS -K - --max-time 20 -o "$RESP" -w '%{http_code}' \
      --data-urlencode "chat_id=${TELEGRAM_ALERT_CHAT_ID}" \
      --data-urlencode "text=${TEXT}" \
      --data-urlencode "disable_web_page_preview=true" 2>/dev/null) || CODE=000
  if [[ "$CODE" == 200 ]] && grep -q '"ok":true' "$RESP"; then
    echo "telegram-alert: отправлено"
    exit 0
  fi
  # 4xx кроме 429 повторять бессмысленно
  if [[ "$CODE" =~ ^4 && "$CODE" != 429 ]]; then break; fi
  [[ $attempt -lt 3 ]] && sleep "${TELEGRAM_RETRY_SLEEP:-3}"
done
echo "telegram-alert: не удалось отправить (HTTP $CODE)" >&2
exit 1
