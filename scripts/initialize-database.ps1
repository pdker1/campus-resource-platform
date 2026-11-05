param([string]$MysqlExe = 'mysql', [switch]$IncludeSamples)
$ErrorActionPreference = 'Stop'
if (-not $env:DB_PASSWORD) { throw 'Set DB_PASSWORD in this process before initializing.' }
$projectRoot = Split-Path -Parent $PSScriptRoot
$databaseName = 'fudan_reservation'
$dbHost = if ($env:DB_HOST) { $env:DB_HOST } else { '127.0.0.1' }
$dbPort = if ($env:DB_PORT) { $env:DB_PORT } else { '3306' }
$dbUser = if ($env:DB_USERNAME) { $env:DB_USERNAME } else { 'root' }
$mysqlArgs = @("--host=$dbHost", "--port=$dbPort", "--user=$dbUser", '--default-character-set=utf8mb4', '--batch', '--skip-column-names')
$previousPassword = $env:MYSQL_PWD
$previousEncoding = $OutputEncoding
try {
    $env:MYSQL_PWD = $env:DB_PASSWORD
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $count = & $MysqlExe @mysqlArgs '--execute=SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA="fudan_reservation";'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect target database.' }
    if ([int]$count -ne 0) { throw 'Target database is not empty; initialization refused. No existing data will be overwritten.' }
    & $MysqlExe @mysqlArgs '--execute=CREATE DATABASE IF NOT EXISTS fudan_reservation CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
    if ($LASTEXITCODE -ne 0) { throw 'Database creation failed.' }
    $files = @('schema.sql', 'base-data.sql')
    if ($IncludeSamples) { $files += 'sample-data.sql' }
    foreach ($file in $files) {
        $sqlPath = Join-Path $projectRoot ('scripts/sql/' + $file)
        [System.IO.File]::ReadAllText($sqlPath, [System.Text.Encoding]::UTF8) | & $MysqlExe @mysqlArgs "--database=$databaseName"
        if ($LASTEXITCODE -ne 0) { throw "Initialization failed at $file; inspect the partial database before any further action. Nothing is dropped automatically." }
    }
    Write-Output 'Initialized fudan_reservation. No other databases were changed.'
} finally {
    $env:MYSQL_PWD = $previousPassword
    $OutputEncoding = $previousEncoding
}
