$ErrorActionPreference = 'Stop'
$processFile = Join-Path (Split-Path $PSScriptRoot -Parent) '.local\processes.json'
if (-not (Test-Path -LiteralPath $processFile)) { Write-Output '没有由启动脚本记录的进程。'; exit }
$processes = Get-Content -Raw -LiteralPath $processFile | ConvertFrom-Json
foreach ($taskProperty in $processes.PSObject.Properties) {
  $process = Get-Process -Id $taskProperty.Value -ErrorAction SilentlyContinue
  $details = Get-CimInstance Win32_Process -Filter "ProcessId=$($taskProperty.Value)" -ErrorAction SilentlyContinue
  $root = Split-Path $PSScriptRoot -Parent
  if ($process -and $details.CommandLine -and $details.CommandLine.Contains($root) -and (($taskProperty.Name -eq 'server' -and $process.ProcessName -eq 'java') -or ($taskProperty.Name -eq 'web' -and $process.ProcessName -eq 'node'))) { Stop-Process -Id $process.Id }
}
Remove-Item -LiteralPath $processFile
Write-Output '本项目启动脚本记录的服务已停止。'
