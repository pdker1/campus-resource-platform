param([ValidateRange(1,65535)][int]$Port)
$ErrorActionPreference = 'Stop'
$workflowJar = Join-Path $PSScriptRoot 'target/reservation-workflow-0.1.0-SNAPSHOT.jar'
if (-not (Test-Path -LiteralPath $workflowJar)) { throw 'Build workflow/pom.xml first.' }
Push-Location -LiteralPath $PSScriptRoot
try {
    $serverArgs = @()
    if ($PSBoundParameters.ContainsKey('Port')) { $serverArgs += "--server.port=$Port" }
    & java '-Dfile.encoding=UTF-8' '-jar' $workflowJar @serverArgs
}
finally { Pop-Location }
