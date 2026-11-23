param([int]$Port = 8082)
$ErrorActionPreference = 'Stop'
$workflowJar = Join-Path $PSScriptRoot 'target/reservation-workflow-0.1.0-SNAPSHOT.jar'
if (-not (Test-Path -LiteralPath $workflowJar)) { throw 'Build workflow/pom.xml first.' }
Push-Location -LiteralPath $PSScriptRoot
try { & java '-Dfile.encoding=UTF-8' '-jar' $workflowJar "--server.port=$Port" }
finally { Pop-Location }
