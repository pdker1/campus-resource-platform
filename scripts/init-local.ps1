param([string]$Database = 'library_web')
$ErrorActionPreference = 'Stop'
if ($Database -notmatch '^[A-Za-z][A-Za-z0-9_]{0,50}$') { throw 'Invalid database name' }
$projectRoot = Split-Path $PSScriptRoot -Parent
$schema = (Join-Path $projectRoot 'Library-Server\src\main\resources\sql\init-web.sql').Replace('\','/')
$seed = (Join-Path $projectRoot 'Library-Server\src\main\resources\sql\seed-web.sql').Replace('\','/')
if (-not $env:DB_PASSWORD) { throw 'Set DB_PASSWORD before initializing MySQL.' }
$previousPassword = $env:MYSQL_PWD
try {
  $env:MYSQL_PWD = $env:DB_PASSWORD
  & mysql.exe --host=127.0.0.1 --user=root --default-character-set=utf8mb4 --execute="CREATE DATABASE IF NOT EXISTS $Database CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
  if ($LASTEXITCODE -ne 0) { throw 'Database creation failed' }
  & mysql.exe --host=127.0.0.1 --user=root --default-character-set=utf8mb4 $Database --execute="source $schema"
  if ($LASTEXITCODE -ne 0) { throw 'Schema initialization failed' }
  & mysql.exe --host=127.0.0.1 --user=root --default-character-set=utf8mb4 $Database --execute="source $seed"
  if ($LASTEXITCODE -ne 0) { throw 'Seed initialization failed' }
  foreach ($migration in @(Get-ChildItem -LiteralPath (Join-Path $projectRoot 'Library-Server\src\main\resources\sql\migrations') -Filter '*.sql' | Sort-Object Name)) {
    $migrationPath = $migration.FullName.Replace('\','/')
    & mysql.exe --host=127.0.0.1 --user=root --default-character-set=utf8mb4 $Database --execute="source $migrationPath"
    if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($migration.Name)" }
  }
  Write-Output "Database ready: $Database. Existing databases were preserved."
} finally { $env:MYSQL_PWD = $previousPassword }
