<#
.SYNOPSIS
  一键发布：部署云函数 + 上传体验版/开发版（Windows PowerShell）

.DESCRIPTION
  调用微信开发者工具的命令行 cli.bat。需先装好开发者工具并登录（管理员微信扫码），
  且在「设置 → 安全设置」里打开服务端口。

.EXAMPLE
  # 先自检
  node scripts\preflight.js

  # 部署 13 个云函数 + 上传一个版本
  .\scripts\publish.ps1 -Env cloud1-xxxxxxxx -Version 1.0.0 -Desc "首版" -Deploy -Upload

.EXAMPLE
  # 只出预览二维码，不部署
  .\scripts\publish.ps1 -Preview
#>
param(
  [string]$Env = '',
  [string]$Version = '1.0.0',
  [string]$Desc = '扫雷对决',
  [switch]$Deploy,
  [switch]$Upload,
  [switch]$Preview,
  [string]$Project = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$log = Join-Path $env:TEMP ("wechat-publish-{0}.log" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))

# node 输出是 UTF-8，先把控制台解码切到 UTF-8，否则中文全是问号
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

function Write-Log([string]$text) {
  $ascii = ($text -replace '[^\x20-\x7E\r\n]', '?')   # 避开 GBK/UTF-8 乱码，只留可读的 ASCII 部分
  Write-Host $ascii
  Add-Content -Path $log -Value $text -Encoding UTF8
}

function Find-Cli {
  $candidates = @(
    'C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat',
    'C:\Program Files\Tencent\微信web开发者工具\cli.bat',
    (Join-Path $env:LOCALAPPDATA 'Programs\Tencent\微信web开发者工具\cli.bat')
  )
  foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
  # 兜底：按盘符搜，限 4 层深度，避免全盘扫描
  foreach ($drive in @('C:\', 'D:\', 'E:\')) {
    if (-not (Test-Path $drive)) { continue }
    $hit = Get-ChildItem -Path $drive -Filter 'cli.bat' -Recurse -Depth 4 -ErrorAction SilentlyContinue |
           Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}

function Invoke-Cli([string[]]$CliArgs, [switch]$AllowFail) {
  Write-Log ("> cli " + ($CliArgs -join ' '))
  $out = & $script:Cli @CliArgs 2>&1 | Out-String
  Write-Log $out
  if ($LASTEXITCODE -ne 0 -and -not $AllowFail) {
    throw "cli 退出码 $LASTEXITCODE，详见 $log"
  }
  return $out
}

$script:Cli = Find-Cli
if (-not $script:Cli) {
  Write-Host "找不到 cli.bat。请先安装微信开发者工具（只有 Windows / macOS 版）。" -ForegroundColor Red
  exit 1
}
Write-Log "cli: $script:Cli"
Write-Log "project: $Project"

# 0. 自检（只提示，不阻断——自检脚本会告诉你哪项没填）
$pf = Join-Path $Project 'scripts\preflight.js'
if (Test-Path $pf) {
  Write-Log "--- preflight ---"
  $pfOut = & node $pf 2>&1 | Out-String
  Write-Host $pfOut
  Add-Content -Path $log -Value $pfOut -Encoding UTF8
  if ($LASTEXITCODE -ne 0) {
    Write-Host "自检未通过，先改掉上面标 x 的两项（AppID / 环境 ID）。" -ForegroundColor Yellow
    exit 1
  }
}

# 1. 登录态
$login = Invoke-Cli @('islogin', '--project', $Project) -AllowFail
if ($login -notmatch '"login"\s*:\s*true') {
  Write-Host "开发者工具未登录。请打开工具，用管理员微信扫码登录后重试。" -ForegroundColor Red
  exit 1
}
Write-Log "islogin: ok"

# 2. open：让 IDE 完成项目解析，后面命令才稳定
Invoke-Cli @('open', '--project', $Project) -AllowFail | Out-Null

# 3. 部署云函数
if ($Deploy) {
  if (-not $Env) { Write-Host "-Deploy 必须带 -Env <云开发环境ID>" -ForegroundColor Red; exit 1 }
  $names = Get-ChildItem -Path (Join-Path $Project 'cloudfunctions') -Directory |
           Where-Object { $_.Name -ne '_shared' } |
           Select-Object -ExpandProperty Name
  Write-Log ("部署 {0} 个云函数: {1}" -f $names.Count, ($names -join ', '))

  # 分批，每批 5 个：单次参数过长/超时都会导致部分失败
  for ($i = 0; $i -lt $names.Count; $i += 5) {
    $batch = $names[$i..([Math]::Min($i + 4, $names.Count - 1))]
    $deployArgs = @('cloud', 'functions', 'deploy', '--project', $Project, '--env', $Env,
              '--names') + $batch + @('--remote-npm-install')
    $out = Invoke-Cli $deployArgs -AllowFail
    if ($out -match 'false') {
      Write-Host "本批有函数部署失败（输出里出现 false），日志：$log" -ForegroundColor Yellow
    }
  }

  # 验证
  Write-Log "--- 校验部署结果 ---"
  Invoke-Cli @('cloud', 'functions', 'list', '--project', $Project, '--env', $Env) -AllowFail | Out-Null
}

# 4. 上传版本
if ($Upload) {
  if ($Version -notmatch '^\d+\.\d+\.\d+$') {
    Write-Host "版本号格式应为 x.y.z（如 1.0.0）" -ForegroundColor Red
    exit 1
  }
  $out = Invoke-Cli @('upload', '--project', $Project, '--version', $Version, '--desc', $Desc) -AllowFail
  if ($out -match 'error|fail|false') {
    Write-Host "上传可能失败，请查看上面输出与 $log" -ForegroundColor Yellow
  } else {
    Write-Host ""
    Write-Host "已上传 $Version。打开 mp.weixin.qq.com → 版本管理 → 开发版本，" -ForegroundColor Green
    Write-Host "可设为体验版（无需审核），或提交审核走正式发布。" -ForegroundColor Green
  }
}

# 5. 预览二维码
if ($Preview) {
  $qr = Join-Path $Project 'preview.png'
  Invoke-Cli @('preview', '--project', $Project, '--qr-output', $qr) -AllowFail | Out-Null
  if (Test-Path $qr) { Write-Host "预览二维码：$qr" -ForegroundColor Green }
}

Write-Host ""
Write-Host "日志：$log"
