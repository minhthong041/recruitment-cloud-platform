#!/usr/bin/env bash
# Tạo .venv và cài thư viện cho từng service Python, tạo .env từ .env.example nếu chưa có.
# Chạy từ thư mục gốc repo:  ./scripts/setup-venvs.sh
# Chỉ một service:           ./scripts/setup-venvs.sh user-service
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ONLY="${1:-}"
PYTHON="${PYTHON:-python3}"
command -v "$PYTHON" >/dev/null 2>&1 || PYTHON=python

for dir in "$ROOT"/services/*/; do
  name="$(basename "$dir")"
  [ -n "$ONLY" ] && [ "$ONLY" != "$name" ] && continue
  echo "==> $name"
  cd "$dir"
  [ -d .venv ] || "$PYTHON" -m venv .venv
  if [ -x .venv/bin/python ]; then VPY=.venv/bin/python; else VPY=.venv/Scripts/python.exe; fi
  "$VPY" -m pip install --disable-pip-version-check -q --upgrade pip
  "$VPY" -m pip install --disable-pip-version-check -q -r requirements-dev.txt
  if [ -f .env.example ] && [ ! -f .env ]; then
    cp .env.example .env
    echo "    đã tạo .env từ .env.example"
  fi
done

if [ -f "$ROOT/frontend/.env.example" ] && [ ! -f "$ROOT/frontend/.env" ]; then
  cp "$ROOT/frontend/.env.example" "$ROOT/frontend/.env"
  echo "==> frontend: đã tạo .env từ .env.example"
fi

echo "Xong. Kích hoạt venv: cd services/<service> && source .venv/bin/activate"
