# SEMRO Studio — 一键发布到 GitHub（Windows PowerShell 7）
# 用法：
#   pwsh -File scripts/publish_github.ps1                                   # 默认 caozihang111/semro-studio，公开仓库
#   pwsh -File scripts/publish_github.ps1 -Repo caozihang111/semro-studio -Name "曹梓航" -Email "you@example.com"
#   pwsh -File scripts/publish_github.ps1 -InstallGit                        # 未安装 Git 时尝试用 winget 安装
#   pwsh -File scripts/publish_github.ps1 -SkipPush                          # 只做本地提交，不推送
#
# 脚本不包含也不读取任何令牌：优先用已登录的 GitHub CLI（gh auth login），否则用 git 已保存的凭据。
param(
  [string]$Repo = 'caozihang111/semro-studio',
  [string]$Tag = 'v2.0.0',
  [string]$Name = '',
  [string]$Email = '',
  [switch]$InstallGit,
  [switch]$SkipPush
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Need-Cmd([string]$name) { $null -ne (Get-Command $name -ErrorAction SilentlyContinue) }
function Gh-Ok { if (-not (Need-Cmd 'gh')) { return $false }; gh auth status *> $null; return ($LASTEXITCODE -eq 0) }

Write-Host "== SEMRO Studio 发布脚本 ==" -ForegroundColor Cyan
Write-Host "仓库目录：$root"

# 1) Git
if (-not (Need-Cmd git)) {
  if ($InstallGit) {
    if (-not (Need-Cmd winget)) { throw "未找到 winget，请手动安装 Git：https://git-scm.com/download/win" }
    Write-Host "正在通过 winget 安装 Git…" -ForegroundColor Yellow
    winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  }
  if (-not (Need-Cmd git)) {
    throw "未找到 git。请安装 Git（https://git-scm.com/download/win）后重新运行，或加 -InstallGit 让脚本尝试 winget 安装。"
  }
}

if (-not (Test-Path -LiteralPath (Join-Path $root '.git'))) {
  git init -b main | Out-Null
  if ($LASTEXITCODE -ne 0) { git init | Out-Null; git checkout -b main | Out-Null }
  Write-Host "已初始化本地仓库（main 分支）"
}

# 2) 用户信息（仅在未配置时使用参数）
$curName = (git config user.name) 2>$null
$curEmail = (git config user.email) 2>$null
if (-not $curName -and $Name) { git config user.name $Name }
if (-not $curEmail -and $Email) { git config user.email $Email }
if (-not (git config user.name) -or -not (git config user.email)) {
  Write-Warning "git 尚未配置 user.name / user.email，请先执行：git config --global user.name `"你的名字`" ; git config --global user.email `"你的邮箱`"（或带 -Name/-Email 参数重跑）"
  throw "缺少 git 提交身份"
}

# 3) 提交
git add -A
$changes = git status --porcelain
if ($changes) {
  git commit -m "release: SEMRO Studio v2.0.0（交大风格 Web 工作台 + 移动端 PWA + B5 后端 + 标注与复核）" | Out-Null
  Write-Host "已提交本地改动"
} else {
  Write-Host "工作区干净，无需新提交"
}
if (-not (git tag -l $Tag)) {
  git tag -a $Tag -m "SEMRO Studio $Tag"
  Write-Host "已创建标签 $Tag"
}
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($SkipPush) { Write-Host "已指定 -SkipPush，到此为止。" -ForegroundColor Yellow; exit 0 }

# 4) 推送
$remoteUrl = (git remote get-url origin 2>$null | Select-Object -First 1)
if (-not $remoteUrl) {
  if (Gh-Ok) {
    Write-Host "使用 GitHub CLI 创建公开仓库 $Repo 并推送…" -ForegroundColor Cyan
    gh repo create $Repo --public --source . --remote origin --push --description "SEMRO Studio：面向中文大模型助手回复的本地可复核内容风险检测工作台（北京交通大学本科毕业设计）"
    if ($LASTEXITCODE -ne 0) { throw "gh repo create 失败，请确认已 gh auth login 且有建仓权限" }
  } else {
    Write-Warning "未检测到 origin 远程，且 GitHub CLI 不可用或未登录（gh auth login）。"
    Write-Host @"

请任选其一完成首次推送：
  A. 安装 GitHub CLI 并登录后重跑本脚本：
       winget install --id GitHub.cli -e --source winget
       gh auth login
       pwsh -File scripts/publish_github.ps1
  B. 手动：在 https://github.com/new 新建公开仓库 $Repo（不要勾选 README/.gitignore），然后执行：
       git remote add origin https://github.com/$Repo.git
       git push -u origin $branch
       git push origin $Tag
"@ -ForegroundColor Yellow
    exit 2
  }
} else {
  Write-Host "推送到已有远程：$remoteUrl"
  git push -u origin $branch
  if ($LASTEXITCODE -ne 0) { throw "git push 失败：请确认凭据（Git Credential Manager 登录 GitHub）与远程地址" }
}
git push origin $Tag 2>$null

# 5) Release（有 gh 时）
if ((Need-Cmd gh) -and ((gh auth status) 2>$null)) {
  $notes = if (Test-Path -LiteralPath 'CHANGELOG.md') { (Get-Content -LiteralPath 'CHANGELOG.md' -Encoding UTF8 -TotalCount 40) -join "`n" } else { "SEMRO Studio $Tag" }
  gh release create $Tag --title "SEMRO Studio $Tag" --notes $notes 2>$null
  if ($LASTEXITCODE -eq 0) { Write-Host "已创建 Release $Tag" -ForegroundColor Green }
}
Write-Host "完成：https://github.com/$Repo" -ForegroundColor Green