@echo off
rem SEMRO Studio 启动脚本（Windows）—— 双击或在终端运行；自动优先使用 B5 主后端，不可用时回退演示后端
chcp 65001 >nul
cd /d "%~dp0.."
set "PY=python"
where python >nul 2>nul
if errorlevel 1 (
  where py >nul 2>nul
  if errorlevel 1 (
    echo [SEMRO Studio] 未找到 Python，请先安装 Python 3.10 及以上，并勾选 "Add python.exe to PATH"。
    pause
    exit /b 1
  )
  set "PY=py -3"
)
echo [SEMRO Studio] 启动中：http://127.0.0.1:8765/   （Ctrl+C 退出）
%PY% app.py --port 8765 --backend auto %*
if errorlevel 1 pause