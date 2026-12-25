# SEMRO Studio 截图脚本（Windows PowerShell 7）
# 用法：先启动服务（python app.py --port 8765 --backend auto），再执行：
#   pwsh -File scripts/take_screenshots.ps1
# 依赖：Google Chrome（无头模式）。脚本把 scripts/shot_harness.html 临时复制到 static/_shot.html，
# 用同源 iframe 驱动真实页面（演示样例、批量、反事实对照、标注中心等），截完即删除临时文件。
param(
  [string]$Repo = (Split-Path -Parent $PSScriptRoot),
  [string]$Base = 'http://127.0.0.1:8765',
  [string]$Chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
)
$ErrorActionPreference = 'Stop'
$out = Join-Path $Repo 'docs\screenshots'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$harness = Join-Path $Repo 'static\_shot.html'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'shot_harness.html') -Destination $harness -Force

$shots = @(
  @{n='01_总览驾驶舱.png';             q='t=dashboard&bk=auto';                      w=1440; h=900;  b=9000},
  @{n='02_检测工作台_B5输出.png';       q='t=analyze&a=0&bk=auto';                    w=1440; h=1280; b=30000},
  @{n='03_批量检测.png';               q='t=batch&bk=demo';                          w=1440; h=900;  b=20000},
  @{n='04_一致性检验_反事实对照.png';   q='t=consistency&arg=counterfactual&bk=demo'; w=1440; h=900;  b=20000},
  @{n='05_复核队列.png';               q='t=review&bk=auto';                         w=1440; h=900;  b=9000},
  @{n='06_审核详情_审计轨迹.png';       q='t=drawer&a=2&bk=auto';                     w=1440; h=900;  b=12000},
  @{n='07_实验与结果.png';             q='t=results&bk=demo';                        w=1440; h=1500; b=9000},
  @{n='08_数据集与标注_数据卡.png';     q='t=datasets&bk=demo';                       w=1440; h=1150; b=9000},
  @{n='09_标注中心_Kappa.png';         q='t=annotate&bk=demo';                       w=1440; h=900;  b=12000},
  @{n='10_模型与设置.png';             q='t=settings&bk=auto';                       w=1440; h=900;  b=9000},
  @{n='11_关于与引用.png';             q='t=about&bk=auto';                          w=1440; h=900;  b=9000},
  @{n='m1_单条检测.png';               q='device=mobile&t=check&a=0';                w=500;  h=900;  b=30000},
  @{n='m2_批量检测.png';               q='device=mobile&t=batch&bk=demo';            w=500;  h=900;  b=20000},
  @{n='m3_审核记录.png';               q='device=mobile&t=history&bk=auto';          w=500;  h=900;  b=10000},
  @{n='m4_记录详情_复核.png';           q='device=mobile&t=history&a=2&bk=auto';      w=500;  h=900;  b=12000},
  @{n='m5_我的.png';                   q='device=mobile&t=me&bk=auto';               w=500;  h=900;  b=9000}
)

try {
  foreach ($s in $shots) {
    $png = Join-Path $out $s.n
    if (Test-Path -LiteralPath $png) { Remove-Item -LiteralPath $png -Force }
    $prof = Join-Path $env:TEMP ('chrome_semro_' + [guid]::NewGuid().ToString('N').Substring(0, 10))
    $url = "$Base/static/_shot.html?$($s.q)"
    $winArg = "--window-size=$($s.w),$($s.h)"
    $shotArg = "--screenshot=$png"
    $profArg = "--user-data-dir=$prof"
    & $Chrome --headless=new --disable-gpu --hide-scrollbars --no-first-run $profArg `
      --force-device-scale-factor=2 $winArg --virtual-time-budget=$($s.b) `
      $shotArg $url 2>$null | Out-Null
    Start-Sleep -Milliseconds 300
    Remove-Item -LiteralPath $prof -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $png) {
      $f = Get-Item -LiteralPath $png
      '{0}  {1:N0} B' -f $f.Name, $f.Length
    } else {
      "MISSING  $($s.n)"
    }
  }
} finally {
  Remove-Item -LiteralPath $harness -Force -ErrorAction SilentlyContinue
}