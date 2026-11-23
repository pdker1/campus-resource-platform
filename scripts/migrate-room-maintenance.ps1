param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Za-z0-9_]+$')]
    [string]$DatabaseName,
    [string]$MysqlExe = 'mysql',
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
if (-not $env:DB_PASSWORD) { throw 'Set DB_PASSWORD in this process.' }
$dbHost = if ($env:DB_HOST) { $env:DB_HOST } else { '127.0.0.1' }
$dbPort = if ($env:DB_PORT) { $env:DB_PORT } else { '3306' }
$dbUser = if ($env:DB_USERNAME) { $env:DB_USERNAME } else { 'root' }
$mysqlArgs = @("--host=$dbHost", "--port=$dbPort", "--user=$dbUser", "--database=$DatabaseName",
    '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names')
$previousPassword = $env:MYSQL_PWD
$previousEncoding = $OutputEncoding

function Invoke-MigrationQuery([string]$Sql) {
    $result = $Sql | & $MysqlExe @mysqlArgs
    if ($LASTEXITCODE -ne 0) { throw 'Migration query failed. Inspect the target database before retrying. DDL commits independently.' }
    return $result
}

function Assert-MaintenanceStructure {
    $columns = @(Invoke-MigrationQuery "SELECT CONCAT(COLUMN_NAME, ':', COLUMN_TYPE, ':', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='room_maintenance_source' ORDER BY ORDINAL_POSITION;")
    $expected = @('id:bigint:NO', 'study_room_id:bigint:NO', 'work_order_id:varchar(64):NO',
        'source_module:varchar(8):NO', 'state:varchar(16):NO', 'started_at:datetime(3):YES',
        'accepted_at:datetime(3):YES', 'created_at:datetime(3):NO', 'updated_at:datetime(3):NO')
    if (@(Compare-Object $expected $columns).Count -ne 0) { throw 'Existing maintenance table columns differ from this migration.' }
    $definition = (Invoke-MigrationQuery 'SHOW CREATE TABLE room_maintenance_source;') -join "`n"
    foreach ($part in @('AUTO_INCREMENT', 'uk_room_maintenance_work_order', 'idx_room_maintenance_room_state',
        'ck_room_maintenance_source', 'ck_room_maintenance_order', 'ck_room_maintenance_state', 'utf8mb4_0900_bin')) {
        if (-not $definition.Contains($part)) { throw "Existing maintenance table is missing $part." }
    }
}

try {
    $env:MYSQL_PWD = $env:DB_PASSWORD
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $roomTable = Invoke-MigrationQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='study_room';"
    if ([int]$roomTable -ne 1) { throw 'Expected an initialized M1 database with study_room.' }
    $exists = Invoke-MigrationQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='room_maintenance_source';"
    if ([int]$exists -eq 1) {
        Assert-MaintenanceStructure
        Write-Output "Maintenance source migration already present in $DatabaseName. Structure verified."
        return
    }
    if (-not $Apply) {
        Write-Output "Preview passed for $DatabaseName. Use -Apply to create room_maintenance_source."
        return
    }
    $migration = Join-Path $PSScriptRoot 'sql/migrations/20261123-room-maintenance-source.sql'
    Invoke-MigrationQuery ([System.IO.File]::ReadAllText($migration, [System.Text.Encoding]::UTF8))
    Assert-MaintenanceStructure
    Write-Output "Applied maintenance source migration to $DatabaseName. Existing resource and reservation records preserved."
} finally {
    $env:MYSQL_PWD = $previousPassword
    $OutputEncoding = $previousEncoding
}
