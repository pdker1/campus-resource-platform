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
function Invoke-AccessQuery([string]$Sql) {
    $result = $Sql | & $MysqlExe @mysqlArgs
    if ($LASTEXITCODE -ne 0) { throw 'Access migration failed. DDL commits independently; inspect the named target before retrying.' }
    return $result
}
$tableSpecs = @{
    management_role = @{
        columns = @('id:bigint:NO','code:varchar(48):NO','name:varchar(50):NO','scope_type:varchar(20):NO','builtin:tinyint:NO','version:bigint:NO','created_at:datetime(3):NO','updated_at:datetime(3):NO')
        indexes = @('PRIMARY:0:id','uk_management_role_code:0:code')
        checks = @('ck_management_role_scope','ck_management_role_builtin','ck_management_role_version','ck_management_role_name')
    }
    management_role_permission = @{
        columns = @('id:bigint:NO','role_id:bigint:NO','permission_key:varchar(64):NO')
        indexes = @('PRIMARY:0:id','uk_management_role_permission:0:role_id,permission_key')
        checks = @()
    }
    management_account_role = @{
        columns = @('id:bigint:NO','account_id:bigint:NO','role_id:bigint:NO')
        indexes = @('PRIMARY:0:id','uk_management_account_role:0:account_id,role_id','idx_management_account_role_role:1:role_id,account_id')
        checks = @()
    }
    management_account_room = @{
        columns = @('id:bigint:NO','account_id:bigint:NO','room_id:bigint:NO')
        indexes = @('PRIMARY:0:id','uk_management_account_room:0:account_id,room_id')
        checks = @()
    }
}
$roleCheckClauses = @{
    ck_management_role_scope = "(scope_type in ('ALL_ROOMS','ASSIGNED_ROOMS'))"
    ck_management_role_builtin = "((builtin in (0,1)) and ((builtin = 0) or ((code = 'SYSTEM_ADMIN') and (scope_type = 'ALL_ROOMS'))))"
    ck_management_role_version = '(version >= 0)'
    ck_management_role_name = '(char_length(trim(name)) > 0)'
}
function Normalize-AccessCheck([string]$Clause) {
    # MySQL adds charset introducers and escapes metadata quotes; retain grouping and literal case.
    return $Clause.Replace('_utf8mb4', '').Replace("\'", "'").Replace('`', '') -replace '\s+', ''
}
$migration = Join-Path $PSScriptRoot 'sql/migrations/20261123-management-access.sql'
$migrationSql = [System.IO.File]::ReadAllText($migration, [System.Text.Encoding]::UTF8)
$bulkGrant = '(?s)INSERT IGNORE INTO management_account_role\(account_id,role_id\)\s*SELECT a\.id,r\.id FROM login_account a CROSS JOIN management_role r\s*WHERE a\.account_type=''ADMIN'' AND r\.code=''SYSTEM_ADMIN'' AND @bootstrap_management;'
if (-not [regex]::IsMatch($migrationSql,$bulkGrant) -and -not $migrationSql.Contains('-- Catalog only. Existing or future ADMIN accounts are never implicitly promoted.')) { throw 'Unknown historical bootstrap shape; refusing implicit grants.' }
$migrationSql = [regex]::Replace($migrationSql,$bulkGrant,'-- Existing ADMINs are never implicitly promoted; use the separate explicit bootstrap action.')
foreach ($table in $tableSpecs.Keys) {
    $commentMatch = [regex]::Match($migrationSql, "(?s)CREATE TABLE IF NOT EXISTS $table \(.+?COMMENT='([^']+)';")
    if (-not $commentMatch.Success) { throw "Missing migration ownership marker for $table." }
    $tableSpecs[$table].comment = $commentMatch.Groups[1].Value
}
function Assert-PresentAccessTables {
    $present = @(Invoke-AccessQuery "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME IN ('management_role','management_role_permission','management_account_role','management_account_room') ORDER BY TABLE_NAME;")
    foreach ($table in $present) {
        $spec = $tableSpecs[$table]
        $columns = @(Invoke-AccessQuery "SELECT CONCAT(COLUMN_NAME,':',COLUMN_TYPE,':',IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' ORDER BY ORDINAL_POSITION;")
        if (@(Compare-Object $spec.columns $columns).Count -ne 0) { throw "Existing $table columns differ from the owned migration." }
        $primary = Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND COLUMN_NAME='id' AND DATA_TYPE='bigint' AND COLUMN_KEY='PRI' AND EXTRA LIKE '%auto_increment%';"
        if ([int]$primary -ne 1) { throw "Expected an auto-increment bigint primary key in $table." }
        $indexes = @(Invoke-AccessQuery "SELECT CONCAT(INDEX_NAME,':',NON_UNIQUE,':',GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',')) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' GROUP BY INDEX_NAME,NON_UNIQUE;")
        if (@(Compare-Object $spec.indexes $indexes).Count -ne 0) { throw "Existing $table indexes differ from the owned migration." }
        $ownership = Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND ENGINE='InnoDB' AND TABLE_COLLATION='utf8mb4_0900_ai_ci' AND TABLE_COMMENT='$($spec.comment)';"
        if ([int]$ownership -ne 1) { throw "Cannot establish migration ownership of $table." }
        $checks = @(Invoke-AccessQuery "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND CONSTRAINT_TYPE='CHECK' AND ENFORCED='YES';")
        if (@(Compare-Object @($spec.checks) $checks).Count -ne 0) { throw "Existing $table CHECK constraints differ from the owned migration." }
        foreach ($check in $checks) {
            $clause = [string](Invoke-AccessQuery "SELECT CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND CONSTRAINT_NAME='$check';")
            if ((Normalize-AccessCheck $clause) -cne (Normalize-AccessCheck $roleCheckClauses[$check])) { throw "Existing $check expression differs from the owned migration." }
        }
        $foreign = Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND CONSTRAINT_TYPE='FOREIGN KEY';"
        if ([int]$foreign -ne 0) { throw "Unexpected physical foreign key in $table." }
        $binary = Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND COLUMN_NAME IN ('code','scope_type','permission_key') AND COLLATION_NAME<>'utf8mb4_0900_bin';"
        if ([int]$binary -ne 0) { throw "Existing $table business keys use an unexpected collation." }
    }
    if ($present.Count -lt 4) {
        foreach ($table in $present) {
            if ([long](Invoke-AccessQuery "SELECT COUNT(*) FROM $table;") -ne 0) { throw 'A partial access catalog contains data; inspect logical references before resuming.' }
        }
    }
    return $present.Count
}
function Assert-AccessStructure {
    if ((Assert-PresentAccessTables) -ne 4) { throw 'Expected all four access tables.' }
    $systemRole = Invoke-AccessQuery "SELECT COUNT(*) FROM management_role WHERE code='SYSTEM_ADMIN' AND builtin=1 AND scope_type='ALL_ROOMS';"
    if ([int]$systemRole -ne 1) { throw 'Expected one immutable school-wide system role.' }
    $checks = Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND TABLE_NAME='operation_log' AND CONSTRAINT_NAME IN ('ck_operation_log_action','ck_operation_log_object') AND ENFORCED='YES';"
    if ([int]$checks -ne 2) { throw 'Expected both operation-log vocabulary checks.' }
    $definition = (Invoke-AccessQuery 'SHOW CREATE TABLE operation_log;') -join "`n"
    foreach ($token in @('MANAGE_ACCESS','UPDATE_SYSTEM_SETTINGS','RETRY_BOOKING_EMAIL','MANAGEMENT_ROLE','SYSTEM_SETTINGS','MOCK_EMAIL')) {
        if (-not $definition.Contains($token)) { throw "Audit vocabulary is missing $token." }
    }
}
try {
    $env:MYSQL_PWD = $env:DB_PASSWORD
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $initialized = Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME IN ('login_account','operation_log','study_room');"
    if ([int]$initialized -ne 3) { throw 'Expected an initialized M1 database.' }
    $existingTables = [int](Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME IN ('management_role','management_role_permission','management_account_role','management_account_room');")
    $legacyPending = $false
    if ([int](Invoke-AccessQuery "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='delivery_schema_history';") -eq 1) {
        $legacyPending = [int](Invoke-AccessQuery "SELECT COUNT(*) FROM delivery_schema_history WHERE version_key='legacy-admins/m1/v1' AND state='RUNNING';") -eq 1
    }
    if ($existingTables -eq 0 -or $legacyPending) {
        # The reviewed complete pre-RBAC model gets one durable ADMIN snapshot.
        # The canonical forward migration resumes that snapshot after interrupted DDL.
        $savedMysql = $env:MYSQL_EXE
        $savedDatadir = $env:DELIVERY_EXPECTED_DATADIR
        try {
            $env:MYSQL_EXE = $MysqlExe
            if (-not $env:DELIVERY_EXPECTED_DATADIR) { $env:DELIVERY_EXPECTED_DATADIR = [string](Invoke-AccessQuery 'SELECT @@datadir;') }
            $canonical = @((Join-Path $PSScriptRoot 'delivery/manage-database.cjs'),'--module','m1','--database',$DatabaseName,'--action','upgrade','--source-root',(Split-Path -Parent $PSScriptRoot))
            if ($Apply) { $canonical += '--apply' }
            & node @canonical
            if ($LASTEXITCODE -ne 0) { throw 'Canonical historical upgrade refused; inspect the explicit target. No administrator set is guessed.' }
            return
        } finally { $env:MYSQL_EXE = $savedMysql; $env:DELIVERY_EXPECTED_DATADIR = $savedDatadir }
    }
    $existing = Assert-PresentAccessTables
    if ($existing -lt 4 -and [long](Invoke-AccessQuery "SELECT COUNT(*) FROM login_account WHERE account_type='ADMIN';") -gt 0) { throw 'Partial legacy access catalog: historical administrator ownership must be diagnosed before upgrading.' }
    if ($existing -eq 4) {
        $roleCount = [long](Invoke-AccessQuery 'SELECT COUNT(*) FROM management_role;')
        $systemCount = [long](Invoke-AccessQuery "SELECT COUNT(*) FROM management_role WHERE code='SYSTEM_ADMIN' AND builtin=1 AND scope_type='ALL_ROOMS';")
        if ($roleCount -gt 0 -and $systemCount -ne 1) { throw 'Existing access data has no valid system role; refusing to reinterpret it as a first bootstrap.' }
        $orphans = [long](Invoke-AccessQuery "SELECT (SELECT COUNT(*) FROM management_role_permission p LEFT JOIN management_role r ON r.id=p.role_id WHERE r.id IS NULL)+(SELECT COUNT(*) FROM management_account_role ar LEFT JOIN management_role r ON r.id=ar.role_id LEFT JOIN login_account a ON a.id=ar.account_id WHERE r.id IS NULL OR a.id IS NULL OR a.account_type<>'ADMIN')+(SELECT COUNT(*) FROM management_account_room ar LEFT JOIN login_account a ON a.id=ar.account_id LEFT JOIN study_room room ON room.id=ar.room_id WHERE a.id IS NULL OR a.account_type<>'ADMIN' OR room.id IS NULL);")
        if ($orphans -ne 0) { throw 'Existing access data contains invalid logical references; inspect before resuming.' }
    }
    if (-not $Apply) {
        Write-Output "Preview passed for $DatabaseName at ${dbHost}:$dbPort. Use -Apply during the coordinated M1/M3 update. Existing grants are preserved; no ADMIN is implicitly promoted."
        return
    }
    Invoke-AccessQuery $migrationSql
    Assert-AccessStructure
    Write-Output "Access migration verified in $DatabaseName. Re-running does not restore removed role assignments."
} finally {
    $env:MYSQL_PWD = $previousPassword
    $OutputEncoding = $previousEncoding
}
