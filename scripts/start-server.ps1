param(
    [ValidateSet('foundation', 'local')][string]$Profile = 'foundation',
    [int]$Port = 8080
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$serverRoot = Join-Path $projectRoot 'server'
$jarPath = Join-Path $serverRoot 'target/reservation-server-0.1.0-SNAPSHOT.jar'
if (-not (Test-Path -LiteralPath $jarPath)) { throw 'Build server first: mvn -f server/pom.xml package' }
Push-Location -LiteralPath $serverRoot
try { & java '-Dfile.encoding=UTF-8' '-jar' $jarPath "--spring.profiles.active=$Profile" "--server.port=$Port" }
finally { Pop-Location }
