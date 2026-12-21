#!/usr/bin/env bash
# Откат на предыдущий установленный выпуск. Можно указать метку явно: ./deploy/rollback.sh v1.1.0
# Та же установка: на рабочем сервисе владельца скачиваются образы предыдущей метки, без сборки на сервере.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-$(cat "$ROOT/.release/previous" 2>/dev/null || true)}"
if [[ -z "$TARGET" ]]; then
  echo "Предыдущий выпуск неизвестен. Укажите метку: $0 vX.Y.Z" >&2
  exit 1
fi
# ALLOW_LOCAL_IMAGE: если эту метку ещё не публиковали в реестр, поднять образ,
# собранный на сервере раньше, и не запускать сборку.
FORCE=1 NO_AUTO_ROLLBACK=1 ALLOW_LOCAL_IMAGE=1 exec "$ROOT/deploy/release.sh" "$TARGET"
