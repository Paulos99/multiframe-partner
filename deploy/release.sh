#!/usr/bin/env bash
# Установка проверенного выпуска одной командой:   ./deploy/release.sh v1.2.0
# Откат на предыдущий выпуск:                       ./deploy/rollback.sh
#
# По умолчанию образы скачиваются из реестра (ghcr.io) и запускаются. На ВМ владельца
# собирать нельзя: сборка интерфейса занимает всю память и вешает сервер.
# Свой сервер команды маркетинга собирает образы сам: BUILD_LOCAL=1 (в окружении или в deploy/.env).
# Токен реестра передаётся только переменной REGISTRY_TOKEN на время команды и в deploy/.env не пишется:
# этот файл попадает в контейнер API.
set -euo pipefail

TAG="${1:-}"
if [[ -z "$TAG" ]]; then
  echo "Использование: $0 vX.Y.Z" >&2
  exit 2
fi
if [[ ! "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z.]+)?$ ]]; then
  echo "Имя выпуска должно быть вида v1.2.3, получено: $TAG" >&2
  exit 2
fi

# Копия скрипта во временном файле: при переключении метки сам файл в каталоге заменяется другой версией.
if [[ -z "${MF_RELEASE_REEXEC:-}" ]]; then
  MF_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  TMP_SCRIPT="$(mktemp)"
  cp "${BASH_SOURCE[0]}" "$TMP_SCRIPT"
  MF_RELEASE_REEXEC=1 MF_ROOT="$MF_ROOT" exec bash "$TMP_SCRIPT" "$@"
fi
ROOT="$MF_ROOT"
SELF_COPY="$(readlink -f "${BASH_SOURCE[0]}")"
cd "$ROOT"
STATE="$ROOT/.release"
ENV_FILE="${ENV_FILE:-$ROOT/deploy/.env}"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$ROOT/deploy/docker-compose.yml")
# Свои дополнения к запуску (тома, адаптер хранилища, свои заголовки): файл на сервере, в репозиторий не попадает.
# Пример: deploy/examples/docker-compose.override.example.yml
if [[ -f "$ROOT/deploy/docker-compose.override.yml" ]]; then
  COMPOSE+=(-f "$ROOT/deploy/docker-compose.override.yml")
fi
mkdir -p "$STATE"

IMAGES_TMP=""
cleanup_images() {
  if [[ -n "${IMAGES_TMP}" && -f "${IMAGES_TMP}" ]]; then
    rm -f "${IMAGES_TMP}"
    IMAGES_TMP=""
  fi
}
trap cleanup_images EXIT

# Перед переключением метки убираем с диска копию этого скрипта, иначе git откажется.
# Исполняется временный файл, не копия в каталоге. После переключения копия возвращается:
# старая метка не должна снова начать собирать образы на ВМ.
prepare_checkout() {
  git checkout -- deploy/release.sh 2>/dev/null || true
}
restore_installer() {
  install -m 755 "$SELF_COPY" "$ROOT/deploy/release.sh"
}
checkout_tag() {
  local target="$1"
  prepare_checkout
  git checkout --quiet --detach "$target"
  restore_installer
}

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Нет файла $ENV_FILE. Скопируйте deploy/.env.example и заполните." >&2
  exit 1
fi
if [[ "$(stat -c '%a' "$ENV_FILE")" != "600" ]]; then
  echo "Права на $ENV_FILE должны быть 600 (chmod 600)." >&2
  exit 1
fi
if grep -qE '^(REGISTRY_TOKEN|PROD_REGISTRY_TOKEN)=' "$ENV_FILE"; then
  echo "Токен реестра нельзя хранить в $ENV_FILE: файл попадает в контейнер API. Передайте REGISTRY_TOKEN только на время установки." >&2
  exit 1
fi
# Правка самого скрипта установки не считается правкой выпуска: на старой метке лежит скрипт, который собирает образы на сервере.
if [[ -n "$(git status --porcelain --untracked-files=no -- . ':(exclude)deploy/release.sh')" ]]; then
  echo "В каталоге есть правки кода. Править код здесь нельзя: изменения вносятся только через репозиторий владельца." >&2
  echo "Верните файлы командой: git checkout -- .   (или клонируйте заново)" >&2
  exit 1
fi

git fetch --tags --force origin "+refs/heads/main:refs/remotes/origin/main"
if ! git rev-parse -q --verify "refs/tags/$TAG^{commit}" >/dev/null; then
  echo "Метка $TAG не найдена в репозитории." >&2
  exit 1
fi
# Выпуск обязан быть на ветке main: на ней проходят проверки и принимаются изменения.
if ! git merge-base --is-ancestor "$TAG^{commit}" origin/main; then
  echo "Метка $TAG не входит в ветку main. Установка отменена." >&2
  exit 1
fi
if [[ "${REQUIRE_SIGNED_TAG:-0}" == "1" ]]; then
  git verify-tag "$TAG"
fi

CURRENT="$(cat "$STATE/current" 2>/dev/null || true)"
if [[ "$CURRENT" == "$TAG" && "${FORCE:-0}" != "1" ]]; then
  echo "Выпуск $TAG уже установлен (для переустановки: FORCE=1)."
  exit 0
fi

echo "==> Переключаемся на $TAG"
checkout_tag "$TAG"

if [[ ! -f "$ROOT/deploy/docker-compose.yml" ]]; then
  echo "В выпуске $TAG нет каталога deploy (он появился позже). Возвращаем $CURRENT." >&2
  if [[ -n "$CURRENT" ]]; then
    checkout_tag "$CURRENT"
  fi
  exit 1
fi

# Окружение важнее файла: workflow владельца передаёт BUILD_LOCAL=0, даже если в файле стоит 1.
resolve_build_local() {
  local raw=""
  if [[ -n "${BUILD_LOCAL+x}" ]]; then
    raw="$BUILD_LOCAL"
  else
    raw="$(grep -E '^BUILD_LOCAL=' "$ENV_FILE" | tail -1 | cut -d= -f2- || true)"
  fi
  raw="$(printf '%s' "$raw" | tr -d '[:space:]"'"'"'')"
  if [[ "$raw" == "1" ]]; then
    printf '1\n'
  else
    printf '0\n'
  fi
}
build_local="$(resolve_build_local)"

IMAGE_PREFIX="${IMAGE_PREFIX:-ghcr.io/paulos99}"
IMAGE_PREFIX="$(printf '%s' "$IMAGE_PREFIX" | tr '[:upper:]' '[:lower:]')"
if [[ ! "$IMAGE_PREFIX" =~ ^[a-z0-9][a-z0-9./_-]*$ ]]; then
  echo "Некорректное имя реестра." >&2
  exit 2
fi
API_IMAGE="${API_IMAGE:-${IMAGE_PREFIX}/multiframe-partner-api}"
WEB_IMAGE="${WEB_IMAGE:-${IMAGE_PREFIX}/multiframe-partner-web}"
if [[ ! "$API_IMAGE" =~ ^[a-z0-9][a-z0-9./_-]*$ || ! "$WEB_IMAGE" =~ ^[a-z0-9][a-z0-9./_-]*$ ]]; then
  echo "Некорректное имя образа." >&2
  exit 2
fi

registry_login() {
  if [[ "$build_local" == "1" || -z "${REGISTRY_TOKEN:-}" ]]; then
    return 0
  fi
  local user="${REGISTRY_USER:-paulos99}"
  if [[ ! "$user" =~ ^[A-Za-z0-9_.-]+$ ]]; then
    echo "Некорректное имя пользователя реестра." >&2
    exit 2
  fi
  local host="${IMAGE_PREFIX%%/*}"
  printf '%s\n' "$REGISTRY_TOKEN" | docker login "$host" --username "$user" --password-stdin >/dev/null
}

# on_pull_fail=local — запустить образ, уже лежащий на сервере, и не собирать новый.
# Нужен откату на метку, которую ещё ни разу не публиковали в реестр.
start_stack() {
  local id="$1"
  local on_pull_fail="${2:-fail}"
  export BUILD_ID="$id"
  if [[ "$build_local" == "1" ]]; then
    echo "==> Собираем образы на этом сервере и запускаем $id"
    "${COMPOSE[@]}" up -d --build --remove-orphans
    return 0
  fi
  echo "==> Скачиваем образы $id и запускаем, без сборки на сервере"
  echo "==> ${API_IMAGE}:${id}"
  echo "==> ${WEB_IMAGE}:${id}"
  cleanup_images
  IMAGES_TMP="$(mktemp)"
  cat > "$IMAGES_TMP" <<EOF
services:
  api:
    image: ${API_IMAGE}:${id}
  web:
    image: ${WEB_IMAGE}:${id}
EOF
  if ! "${COMPOSE[@]}" -f "$IMAGES_TMP" pull api web; then
    cleanup_images
    if [[ "$on_pull_fail" != "local" ]]; then
      echo "!! Не удалось скачать образы ${id}. Сборки на сервере нет." >&2
      return 1
    fi
    echo "!! В реестре нет образов ${id}. Запускаем образ, уже собранный на этом сервере, без новой сборки." >&2
    "${COMPOSE[@]}" up -d --no-build --remove-orphans
    return 0
  fi
  "${COMPOSE[@]}" -f "$IMAGES_TMP" up -d --no-build --remove-orphans
  cleanup_images
}

registry_login
unset REGISTRY_TOKEN || true
pull_fail_mode="fail"
if [[ "${ALLOW_LOCAL_IMAGE:-0}" == "1" ]]; then
  pull_fail_mode="local"
fi
start_stack "$TAG" "$pull_fail_mode"

PORT="$(grep -E '^WEB_PORT=' "$ENV_FILE" | tail -1 | cut -d= -f2 | tr -d '[:space:]' || true)"
PORT="${PORT:-8081}"
ok=0
for _ in $(seq 1 30); do
  served="$(curl -fsS "http://127.0.0.1:$PORT/cabinet/version.json" 2>/dev/null | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' || true)"
  api="$(curl -fsS "http://127.0.0.1:$PORT/cabinet-api/health" 2>/dev/null || true)"
  if [[ "$served" == "$TAG" && "$api" == *'"ok":true'* ]]; then ok=1; break; fi
  sleep 2
done

if [[ "$ok" != "1" ]]; then
  echo "!! Проверка после запуска не прошла (сайт: '${served:-нет ответа}', API: '${api:-нет ответа}')." >&2
  if [[ -n "$CURRENT" && "$CURRENT" != "$TAG" && "${NO_AUTO_ROLLBACK:-0}" != "1" ]]; then
    echo "!! Возвращаем предыдущий выпуск $CURRENT" >&2
    checkout_tag "$CURRENT"
    start_stack "$CURRENT" local
  fi
  exit 1
fi

if [[ -n "$CURRENT" && "$CURRENT" != "$TAG" ]]; then
  echo "$CURRENT" > "$STATE/previous"
fi
echo "$TAG" > "$STATE/current"
echo "==> Готово: установлен $TAG (предыдущий: $(cat "$STATE/previous" 2>/dev/null || echo нет))"
