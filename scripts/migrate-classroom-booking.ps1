param(
    [Parameter(Mandatory=$true)] [ValidatePattern('^[A-Za-z0-9_]+$')] [string]$DatabaseName,
    [string]$MysqlExe='mysql',
    [switch]$Apply
)
$ErrorActionPreference='Stop'
if (-not $env:DB_PASSWORD) { throw 'Set DB_PASSWORD in this process.' }
$dbHost=if($env:DB_HOST){$env:DB_HOST}else{'127.0.0.1'}
$dbPort=if($env:DB_PORT){$env:DB_PORT}else{'3306'}
$dbUser=if($env:DB_USERNAME){$env:DB_USERNAME}else{'root'}
$arguments=@('--no-defaults','--protocol=TCP',"--host=$dbHost","--port=$dbPort","--user=$dbUser","--database=$DatabaseName",'--connect-timeout=5','--default-character-set=utf8mb4','--batch','--raw','--skip-column-names')
$previousPassword=$env:MYSQL_PWD;$previousEncoding=$OutputEncoding
$sqlPath=Join-Path $PSScriptRoot 'sql/migrations/20261123-classroom-booking.sql'
$migration=[System.IO.File]::ReadAllText($sqlPath,[System.Text.Encoding]::UTF8)
function Query([string]$Sql) {
    $value=$Sql | & $MysqlExe @arguments
    if($LASTEXITCODE -ne 0){throw 'Classroom migration query failed. DDL is independently committed; inspect the explicit target before retrying.'}
    return $value
}
$specs=@{
    classroom_applicant=@{
        columns=@('id:bigint:NO','account_id:bigint:NO','eligible:tinyint:NO','version:bigint:NO','updated_by:bigint:YES','created_at:datetime(3):NO','updated_at:datetime(3):NO')
        indexes=@('PRIMARY:0:id','uk_classroom_applicant_account:0:account_id')
        checks=@('ck_classroom_applicant_eligible','ck_classroom_applicant_version')
    }
    classroom_booking_source=@{
        columns=@('id:bigint:NO','study_room_id:bigint:NO','application_id:varchar(64):NO','source_module:varchar(8):NO','state:varchar(16):NO','applicant_account_id:bigint:YES','initial_reviewer_account_id:bigint:YES','final_reviewer_account_id:bigint:YES','start_at:datetime(3):YES','end_at:datetime(3):YES','submitted_at:datetime(3):YES','deadline_at:datetime(3):YES','effective_at:datetime(3):YES','released_at:datetime(3):YES','request_hash:char(64):YES','created_at:datetime(3):NO','updated_at:datetime(3):NO')
        indexes=@('PRIMARY:0:id','uk_classroom_booking_application:0:application_id','idx_classroom_booking_interval:1:study_room_id,state,start_at,end_at')
        checks=@('ck_classroom_booking_module','ck_classroom_booking_state','ck_classroom_booking_payload','ck_classroom_booking_hour')
    }
}
$checkClauses=@{
    ck_classroom_applicant_eligible='(eligible in (0,1))'
    ck_classroom_applicant_version='(version >= 0)'
    ck_classroom_booking_module="(source_module = 'M2')"
    ck_classroom_booking_state="(((state = 'ACTIVE') and (released_at is null) and (request_hash is not null)) or ((state = 'RELEASED') and (released_at is not null)))"
    ck_classroom_booking_payload='(((request_hash is null) and (applicant_account_id is null) and (initial_reviewer_account_id is null) and (final_reviewer_account_id is null) and (start_at is null) and (end_at is null) and (submitted_at is null) and (deadline_at is null) and (effective_at is null)) or ((request_hash is not null) and (applicant_account_id is not null) and (initial_reviewer_account_id is not null) and (final_reviewer_account_id is not null) and (start_at is not null) and (end_at is not null) and (submitted_at is not null) and (deadline_at is not null) and (effective_at is not null) and (end_at > start_at) and (submitted_at <= effective_at) and (effective_at < deadline_at) and (applicant_account_id <> initial_reviewer_account_id) and (applicant_account_id <> final_reviewer_account_id) and (initial_reviewer_account_id <> final_reviewer_account_id)))'
    ck_classroom_booking_hour='((start_at is null) or ((minute(start_at) = 0) and (second(start_at) = 0) and (microsecond(start_at) = 0) and (minute(end_at) = 0) and (second(end_at) = 0) and (microsecond(end_at) = 0)))'
}
function Normalize-Check([string]$Clause) {return $Clause.Replace('_utf8mb4','').Replace("\'", "'").Replace('`','') -replace '\s+',''}
function Check-Existing {
    $column=[int](Query "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='study_room' AND COLUMN_NAME='classroom_booking_enabled';")
    if($column -eq 1){
        $valid=[int](Query "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='study_room' AND COLUMN_NAME='classroom_booking_enabled' AND COLUMN_TYPE='tinyint' AND IS_NULLABLE='NO' AND COLUMN_DEFAULT='0';")
        if($valid -ne 1){throw 'Existing classroom booking switch differs from this migration.'}
        $switch=[int](Query "SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND TABLE_NAME='study_room' AND CONSTRAINT_NAME='ck_study_room_classroom' AND CONSTRAINT_TYPE='CHECK' AND ENFORCED='YES';")
        $clause=if($switch -eq 1){[string](Query "SELECT CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND CONSTRAINT_NAME='ck_study_room_classroom';")}else{''}
        if((Normalize-Check $clause) -cne (Normalize-Check '(classroom_booking_enabled in (0,1))')){throw 'Existing classroom booking switch CHECK differs from this migration.'}
    }
    $present=@(Query "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME IN ('classroom_applicant','classroom_booking_source');")
    foreach($table in $present){
        $spec=$specs[$table]
        $columns=@(Query "SELECT CONCAT(COLUMN_NAME,':',COLUMN_TYPE,':',IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' ORDER BY ORDINAL_POSITION;")
        if(@(Compare-Object $spec.columns $columns).Count -ne 0){throw "Existing $table columns differ from this migration."}
        $primary=[int](Query "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND COLUMN_NAME='id' AND COLUMN_KEY='PRI' AND EXTRA LIKE '%auto_increment%';")
        if($primary -ne 1){throw "Expected an auto-increment primary key in $table."}
        $indexes=@(Query "SELECT CONCAT(INDEX_NAME,':',NON_UNIQUE,':',GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',')) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' GROUP BY INDEX_NAME,NON_UNIQUE;")
        if(@(Compare-Object $spec.indexes $indexes).Count -ne 0){throw "Existing $table indexes differ from this migration."}
        $checks=@(Query "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND CONSTRAINT_TYPE='CHECK' AND ENFORCED='YES';")
        if(@(Compare-Object $spec.checks $checks).Count -ne 0){throw "Existing $table CHECK constraints differ from this migration."}
        foreach($check in $checks){
            $clause=[string](Query "SELECT CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND CONSTRAINT_NAME='$check';")
            if((Normalize-Check $clause) -cne (Normalize-Check $checkClauses[$check])){throw "Existing $check expression differs from this migration."}
        }
        $binary=[int](Query "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND COLUMN_NAME IN ('application_id','source_module','state','request_hash') AND COLLATION_NAME<>'utf8mb4_0900_bin';")
        if($binary -ne 0){throw "Existing $table business keys use an unexpected collation."}
        $comment=[regex]::Match($migration,"(?s)CREATE TABLE IF NOT EXISTS $table \(.+?COMMENT='([^']+)';").Groups[1].Value
        $owned=[int](Query "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND ENGINE='InnoDB' AND TABLE_COLLATION='utf8mb4_0900_ai_ci' AND TABLE_COMMENT='$comment';")
        if($owned -ne 1){throw "Cannot establish migration ownership of $table."}
        $foreign=[int](Query "SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='$DatabaseName' AND TABLE_NAME='$table' AND CONSTRAINT_TYPE='FOREIGN KEY';")
        if($foreign -ne 0){throw "Unexpected physical foreign key in $table."}
    }
    return $present.Count+$column
}
try {
    $env:MYSQL_PWD=$env:DB_PASSWORD;$OutputEncoding=[System.Text.UTF8Encoding]::new($false)
    $initialized=[int](Query "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DatabaseName' AND TABLE_NAME IN ('study_room','reservation','login_account','management_role','operation_log');")
    if($initialized -ne 5){throw 'Expected an initialized current M1 database.'}
    $current=Check-Existing
    if(-not $Apply){Write-Output "Preview passed for $DatabaseName at ${dbHost}:$dbPort; $current/3 classroom structures present. Use -Apply to continue. Existing rooms remain opt-out.";return}
    Query $migration
    if((Check-Existing) -ne 3){throw 'Classroom structures are incomplete after migration.'}
    Write-Output "Classroom booking migration verified in $DatabaseName. Existing flags, applicant grants, personal reservations and source history preserved."
} finally {$env:MYSQL_PWD=$previousPassword;$OutputEncoding=$previousEncoding}
