#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SEMRO Studio 入口。

用法：
  python app.py                         # 默认 127.0.0.1:8765，auto 后端（B5 不可用自动回退演示）
  python app.py --port 8765 --backend demo
  python app.py --open                  # 启动后尝试打开默认浏览器
环境变量：SEMRO_HOST / SEMRO_PORT / SEMRO_DB / SEMRO_BACKEND / SEMRO_RUNTIME / SEMRO_QWEN_DIR / SEMRO_ADAPTERS_DIR
"""
import argparse
import os
import sys
import threading
import time
import webbrowser


def main():
    ap = argparse.ArgumentParser(description="SEMRO Studio v2.0.0")
    ap.add_argument("--host", default=os.environ.get("SEMRO_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("SEMRO_PORT", "8765")))
    ap.add_argument("--backend", choices=["auto", "b5", "demo"], default=os.environ.get("SEMRO_BACKEND", "auto"))
    ap.add_argument("--db", default=os.environ.get("SEMRO_DB", ""))
    ap.add_argument("--open", action="store_true", help="启动后打开浏览器")
    args = ap.parse_args()

    os.environ["SEMRO_HOST"] = args.host
    os.environ["SEMRO_PORT"] = str(args.port)
    os.environ["SEMRO_BACKEND"] = args.backend
    if args.db:
        os.environ["SEMRO_DB"] = args.db

    from semro import server  # 在设置环境变量之后导入
    if args.open:
        def _open():
            time.sleep(0.8)
            try:
                webbrowser.open(f"http://{args.host}:{args.port}/")
            except Exception:
                pass
        threading.Thread(target=_open, daemon=True).start()
    server.run(args.host, args.port)


if __name__ == "__main__":
    sys.exit(main() or 0)