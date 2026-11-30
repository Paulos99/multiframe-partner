#!/usr/bin/env bash
# Запуск на раннере GitHub Actions, не на сервере.
# Передаёт токен реестра на ВМ через stdin ssh и не печатает его.
# Токен — переменная REGISTRY_TOKEN (пустая, если пакеты открыты и вход не нужен).
# Адрес — переменная TARGET (user@host). Текст команды для ВМ читается со стандартного ввода.
set +x
set -euo pipefail

TARGET="${TARGET:?Нет адреса SSH}"
# Убираем пробелы по краям, но не печатаем значение.
TARGET="${TARGET#"${TARGET%%[![:space:]]*}"}"
TARGET="${TARGET%"${TARGET##*[![:space:]]}"}"
if [[ ! "$TARGET" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9._:-]+$ ]]; then
  echo "Некорректный адрес SSH" >&2
  exit 2
fi

IMAGE_PREFIX="${IMAGE_PREFIX:-ghcr.io/paulos99}"
IMAGE_PREFIX="$(printf '%s' "$IMAGE_PREFIX" | tr '[:upper:]' '[:lower:]')"
REGISTRY_USER="${REGISTRY_USER:-paulos99}"
if [[ ! "$IMAGE_PREFIX" =~ ^[a-z0-9][a-z0-9./_-]*$ || ! "$REGISTRY_USER" =~ ^[A-Za-z0-9_.-]+$ ]]; then
  echo "Некорректные параметры реестра" >&2
  exit 2
fi

{
  printf 'REGISTRY_TOKEN=%q\n' "${REGISTRY_TOKEN:-}"
  printf 'REGISTRY_USER=%q\n' "$REGISTRY_USER"
  printf 'IMAGE_PREFIX=%q\n' "$IMAGE_PREFIX"
  printf 'TAG=%q\n' "${TAG:-}"
  cat
} | ssh -o BatchMode=yes -o IdentitiesOnly=yes "$TARGET" bash -s
