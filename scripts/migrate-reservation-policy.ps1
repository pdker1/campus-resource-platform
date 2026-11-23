param(
    [Parameter(Mandatory = $true)] [ValidatePattern('^[A-Za-z0-9_]+$')] [string]$DatabaseName,
    [string]$MysqlExe = 'mysql',
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
if (-not $env:DB_PASSWORD) { throw 'Set DB_PASSWORD in this process.' }
$dbHost = if ($env:DB_HOST) { $env:DB_HOST } else { '127.0.0.1' }
$dbPort = if ($env:DB_PORT) { $env:DB_PORT } else { '3306' }
$dbUser = if ($env:DB_USERNAME) { $env:DB_USERNAME } else { 'root' }
$mysqlArgs = @('--no-defaults', '--protocol=TCP', "--host=$dbHost", "--port=$dbPort", "--user=$dbUser", "--database=$DatabaseName",
    '--connect-timeout=5', '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names')
$previousPassword = $env:MYSQL_PWD
$previousEncoding = $OutputEncoding
function Invoke-PolicyQuery([string]$Sql) {
    $result = $Sql | & $MysqlExe @mysqlArgs
    if ($LASTEXITCODE -ne 0) { throw 'Policy migration query failed. DDL commits independently; inspect the explicit target before retrying.' }
    return $result
}
function Assert-PolicyStructure {
    $columns = @(Invoke-PolicyQuery "SELECT CONCAT(COLUMN_NAME, ':', COLUMN_TYPE, ':', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='reservation_policy' ORDER BY ORDINAL_POSITION;")
    $expected = @('id:bigint:NO', 'policy_key:varchar(16):NO', 'max_single_hours:tinyint:NO', 'version:bigint:NO', 'updated_by:bigint:YES', 'created_at:datetime(3):NO', 'updated_at:datetime(3):NO')
    if (@(Compare-Object $expected $columns).Count -ne 0) { throw 'Existing reservation policy columns differ from this migration.' }
    $definition = (Invoke-PolicyQuery 'SHOW CREATE TABLE reservation_policy;') -join "`n"
    foreach ($part in @('AUTO_INCREMENT', 'uk_reservation_policy_key', 'ck_reservation_policy_global', 'ck_reservation_policy_hours', 'ck_reservation_policy_version', 'utf8mb4_0900_bin')) {
        if (-not $definition.Contains($part)) { throw "Existing reservation policy is missing $part." }
    }
}
try {
    $env:MYSQL_PWD = $env:DB_PASSWORD
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $initialized = Invoke-PolicyQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='login_account';"
    if ([int]$initialized -ne 1) { throw 'Expected an initialized M1 database with login_account.' }
    $exists = Invoke-PolicyQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='reservation_policy';"
    if ([int]$exists -eq 1) { Assert-PolicyStructure }
    if (-not $Apply) {
        Write-Output "Preview passed for $DatabaseName. Use -Apply to create the policy table and insert a missing GLOBAL default; existing values are preserved."
        return
    }
    $migration = Join-Path $PSScriptRoot 'sql/migrations/20261123-reservation-policy.sql'
    Invoke-PolicyQuery ([System.IO.File]::ReadAllText($migration, [System.Text.Encoding]::UTF8))
    Assert-PolicyStructure
    $valid = Invoke-PolicyQuery "SELECT COUNT(*) FROM reservation_policy WHERE policy_key='GLOBAL' AND max_single_hours BETWEEN 1 AND 24 AND version>=0;"
    if ([int]$valid -ne 1) { throw 'Expected one valid GLOBAL policy after migration.' }
    Write-Output "Reservation policy migration is present in $DatabaseName. Existing settings and reservation history preserved."
} finally {
    $env:MYSQL_PWD = $previousPassword
    $OutputEncoding = $previousEncoding
}
