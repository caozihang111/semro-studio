#!/usr/bin/env bash
# SEMRO Studio 启动脚本（macOS / Linux）
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3}"
if ! command -v "$PY" >/dev/null 2>&1; then
  echo "[SEMRO Studio] 未找到 python3，请先安装 Python 3.10+。" >&2
  exit 1
fi
echo "[SEMRO Studio] 启动中：http://127.0.0.1:8765/  （Ctrl+C 退出）"
exec "$PY" app.py --port "${SEMRO_PORT:-8765}" --backend "${SEMRO_BACKEND:-auto}" "$@"