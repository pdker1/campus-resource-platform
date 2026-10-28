param([switch]$Build)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$localDir = Join-Path $projectRoot '.local'
$envFile = Join-Path $localDir 'env.ps1'
if (-not (Test-Path -LiteralPath $envFile)) { throw '请先参考 README.md 创建 .local/env.ps1 本地配置。' }
. $envFile
Set-Location -LiteralPath $projectRoot
& (Join-Path $PSScriptRoot 'init-local.ps1')
$serverRoot = Join-Path $projectRoot 'Library-Server'
$webRoot = Join-Path $projectRoot 'Library-vue'
if ($Build -or -not (Test-Path -LiteralPath (Join-Path $serverRoot 'target\Library-Server-1.0.jar'))) {
  Push-Location -LiteralPath $serverRoot
  try { & mvn.cmd -q clean package; if ($LASTEXITCODE -ne 0) { throw '后端构建失败' } } finally { Pop-Location }
}
if (-not (Test-Path -LiteralPath (Join-Path $webRoot 'node_modules\@vue\cli-service'))) {
  Push-Location -LiteralPath $webRoot
  try { & npm.cmd ci --no-audit --no-fund --cache (Join-Path $localDir 'npm-cache'); if ($LASTEXITCODE -ne 0) { throw '前端依赖安装失败' } } finally { Pop-Location }
}
$processes = @{}
$processFile = Join-Path $localDir 'processes.json'
if (Test-Path -LiteralPath $processFile) {
  $previousProcesses = Get-Content -Raw -LiteralPath $processFile | ConvertFrom-Json
  foreach ($entry in $previousProcesses.PSObject.Properties) {
    if (Get-Process -Id $entry.Value -ErrorAction SilentlyContinue) { $processes[$entry.Name] = $entry.Value }
  }
}
if (-not (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue)) {
  $server = Start-Process -FilePath 'java.exe' -ArgumentList @('-jar', ('"' + (Join-Path $serverRoot 'target\Library-Server-1.0.jar') + '"')) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $localDir 'server.log') -RedirectStandardError (Join-Path $localDir 'server-error.log') -PassThru
  $processes.server = $server.Id
}
if (-not (Get-NetTCPConnection -LocalPort 8070 -State Listen -ErrorAction SilentlyContinue)) {
  $web = Start-Process -FilePath 'node.exe' -ArgumentList @(('"' + (Join-Path $webRoot 'node_modules\@vue\cli-service\bin\vue-cli-service.js') + '"'), 'serve', '--host', '127.0.0.1') -WorkingDirectory $webRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $localDir 'web.log') -RedirectStandardError (Join-Path $localDir 'web-error.log') -PassThru
  $processes.web = $web.Id
}
if ($processes.Count) { $processes | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $localDir 'processes.json') }
Write-Output '网页地址：http://127.0.0.1:8070/#/login（初次编译请稍候）'
Write-Output '日志目录：.local/'
