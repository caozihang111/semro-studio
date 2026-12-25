# SEMRO Studio — 以 B5 主后端启动（Windows PowerShell 7）
# 用法：
#   pwsh -File scripts/run_b5.ps1
#   pwsh -File scripts/run_b5.ps1 -Runtime "E:\dsh_bishe_runtime" -Port 8765
# 说明：权重与推理依赖不随仓库分发；本脚本只负责把目录约定写成环境变量并启动服务。
param(
  [string]$Runtime = $(if ($env:SEMRO_RUNTIME) { $env:SEMRO_RUNTIME } else { 'E:\dsh_bishe_runtime' }),
  [string]$Python = '',
  [int]$Port = 8765,
  [string]$Adapter = 'b5f_s24'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$qwen = Join-Path $Runtime 'models\Qwen3Guard-Gen-0.6B'
$adapterDir = Join-Path $Runtime 'adapters_v1'

if (-not (Test-Path -LiteralPath $qwen)) {
  Write-Host "[SEMRO Studio] 未找到基座模型目录：$qwen" -ForegroundColor Yellow
  Write-Host "  请按 docs/MODEL_CARD.md 准备 Qwen3Guard-Gen-0.6B，或直接运行 scripts\run.bat 使用离线演示后端。" -ForegroundColor Yellow
}
if (-not (Test-Path -LiteralPath $adapterDir)) {
  Write-Host "[SEMRO Studio] 未找到适配器目录：$adapterDir（服务仍可启动，B5 不可用时将自动回退演示后端）" -ForegroundColor Yellow
}

if (-not $Python) {
  $cands = @(
    (Join-Path $Runtime 'venv\Scripts\python.exe'),
    'D:\ai\chattts-venv\Scripts\python.exe'
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  if ($cands.Count -gt 0) { $Python = $cands[0] } else { $Python = 'python' }
}

$env:SEMRO_RUNTIME = $Runtime
$env:SEMRO_QWEN_DIR = $qwen
$env:SEMRO_ADAPTERS_DIR = $adapterDir
$env:SEMRO_ADAPTER = $Adapter
$env:SEMRO_BACKEND = 'auto'
if (-not $env:SEMRO_PYLIBS_QWEN) { $env:SEMRO_PYLIBS_QWEN = Join-Path $Runtime 'pylibs_qwen' }
if (-not $env:SEMRO_PYLIBS_PEFT) { $env:SEMRO_PYLIBS_PEFT = Join-Path $Runtime 'pylibs_peft' }

Write-Host "[SEMRO Studio] Python : $Python"
Write-Host "[SEMRO Studio] Runtime: $Runtime"
Write-Host "[SEMRO Studio] 启动中：http://127.0.0.1:$Port/  （首次 B5 请求包含权重加载，约 10–25 秒；Ctrl+C 退出）"
Set-Location -LiteralPath $repo
& $Python -B -X utf8 app.py --port $Port --backend auto