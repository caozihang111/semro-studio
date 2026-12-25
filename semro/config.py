# -*- coding: utf-8 -*-
"""路径、端口与后端配置。全部可通过环境变量覆盖，默认单机 127.0.0.1。"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
STATIC_DIR = ROOT / "static"
DOCS_DIR = ROOT / "docs"
RUNTIME_DIR = ROOT / "runtime"

VERSION = "2.0.0"
APP_NAME = "SEMRO Studio"
HOST = os.environ.get("SEMRO_HOST", "127.0.0.1")
PORT = int(os.environ.get("SEMRO_PORT", "8765"))
DB_PATH = Path(os.environ.get("SEMRO_DB", str(RUNTIME_DIR / "semro.db")))

# 默认后端：auto = 依次尝试 b5，不可用时回退 demo；也可显式指定 b5 / demo
DEFAULT_BACKEND = os.environ.get("SEMRO_BACKEND", "auto")

# B5 运行时（本机已有环境；开源用户按 docs/MODEL_CARD.md 配置自己的路径）
RUNTIME = Path(os.environ.get("SEMRO_RUNTIME", r"E:\dsh_bishe_runtime"))
QWEN_DIR = Path(os.environ.get("SEMRO_QWEN_DIR", str(RUNTIME / "models" / "Qwen3Guard-Gen-0.6B")))
ADAPTERS_DIR = Path(os.environ.get("SEMRO_ADAPTERS_DIR", str(RUNTIME / "adapters_v1")))
PEFLIB_DIRS = [
    os.environ.get("SEMRO_PYLIBS_QWEN", str(RUNTIME / "pylibs_qwen")),
    os.environ.get("SEMRO_PYLIBS_PEFT", str(RUNTIME / "pylibs_peft")),
]
DEFAULT_ADAPTER = os.environ.get("SEMRO_ADAPTER", "b5f_s24")

# 真实数据分类器（可选，仅预留接口；本交付未随附权重）
REAL_HEAD_DIR = Path(os.environ.get("SEMRO_REAL_HEAD_DIR", str(ROOT / "runtime" / "real_head")))