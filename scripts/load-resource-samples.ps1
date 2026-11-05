param([string]$MysqlExe = 'mysql')
$ErrorActionPreference = 'Stop'
if (-not $env:DB_PASSWORD) { throw 'Set DB_PASSWORD for this process.' }
$projectRoot = Split-Path -Parent $PSScriptRoot
$dbHost = if ($env:DB_HOST) { $env:DB_HOST } else { '127.0.0.1' }
$dbPort = if ($env:DB_PORT) { $env:DB_PORT } else { '3306' }
$dbUser = if ($env:DB_USERNAME) { $env:DB_USERNAME } else { 'root' }
$mysqlArgs = @("--host=$dbHost", "--port=$dbPort", "--user=$dbUser", '--database=fudan_reservation', '--default-character-set=utf8mb4', '--batch', '--skip-column-names')
$previousPassword = $env:MYSQL_PWD
$previousEncoding = $OutputEncoding
try {
    $env:MYSQL_PWD = $env:DB_PASSWORD
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $count = & $MysqlExe @mysqlArgs '--execute=SELECT (SELECT COUNT(*) FROM campus)+(SELECT COUNT(*) FROM building)+(SELECT COUNT(*) FROM building_floor)+(SELECT COUNT(*) FROM study_room)+(SELECT COUNT(*) FROM seat);'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect resource tables.' }
    if ([long]$count -ne 0) { throw 'Resource tables are not empty. No samples loaded; existing data will not be changed.' }
    $departments = & $MysqlExe @mysqlArgs '--execute=SELECT COUNT(*) FROM department WHERE name IN ("计算机科学技术学院","数学科学学院","新闻学院");'
    if ($LASTEXITCODE -ne 0 -or [int]$departments -ne 3) { throw 'Load the confirmed department dictionary first.' }
    [System.IO.File]::ReadAllText((Join-Path $projectRoot 'scripts/sql/resource-sample-data.sql'),[System.Text.Encoding]::UTF8) | & $MysqlExe @mysqlArgs
    if ($LASTEXITCODE -ne 0) { throw 'Sample load failed. Inspect the transaction result; nothing is dropped or overwritten automatically.' }
    Write-Output 'Loaded original prototype resource samples; accounts and passwords were not modified.'
} finally {
    $env:MYSQL_PWD = $previousPassword
    $OutputEncoding = $previousEncoding
}
