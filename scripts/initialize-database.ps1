param(
    [Parameter(Mandatory=$true)] [ValidatePattern('^[A-Za-z][A-Za-z0-9_]{0,63}$')] [string]$DatabaseName,
    [string]$MysqlExe='mysql', [switch]$IncludeSamples, [switch]$Apply
)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
$previousMysql=$env:MYSQL_EXE
$previousExamples=$env:DELIVERY_ALLOW_EXAMPLES
try {
    $env:MYSQL_EXE=$MysqlExe
    $arguments=@((Join-Path $PSScriptRoot 'delivery/manage-database.cjs'),'--module','m1','--database',$DatabaseName,'--action','initialize','--source-root',$projectRoot)
    if($Apply){$arguments+='--apply'}
    & node @arguments
    if($LASTEXITCODE -ne 0){throw 'Explicit database initialization failed. Inspect the named target; nothing is dropped.'}
    if($IncludeSamples -and $Apply){
        $env:DELIVERY_ALLOW_EXAMPLES='true'
        & node (Join-Path $PSScriptRoot 'delivery/manage-database.cjs') --module m1 --database $DatabaseName --action examples --source-root $projectRoot --apply
        if($LASTEXITCODE -ne 0){throw 'Explicit optional examples failed; no existing rows are overwritten.'}
    }
} finally {$env:MYSQL_EXE=$previousMysql;$env:DELIVERY_ALLOW_EXAMPLES=$previousExamples}
