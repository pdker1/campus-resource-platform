param()
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$toolRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot '.tools/delivery-platform'))
$lockFile = Join-Path $projectRoot 'deploy/ci/platform-tools.lock.json'
$lockData = Get-Content -Raw -LiteralPath $lockFile | ConvertFrom-Json
New-Item -ItemType Directory -Force -Path $toolRoot | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
foreach ($component in @('gitea', 'runner')) {
    $entry = $lockData.$component
    $fileName = if ($component -eq 'gitea') { 'gitea.exe' } else { 'gitea-runner.exe' }
    $destination = [IO.Path]::GetFullPath((Join-Path $toolRoot $fileName))
    if (-not $destination.StartsWith($toolRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Tool path escaped its directory' }
    if ((Test-Path -LiteralPath $destination) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $destination).Hash.ToLowerInvariant() -eq $entry.sha256)) {
        Write-Output "$component $($entry.version): existing official checksum matches"
        continue
    }
    if (-not $entry.url.StartsWith('https://dl.gitea.com/')) { throw 'Only the pinned official download origin is accepted' }
    $download = $destination + '.download'
    Invoke-WebRequest -UseBasicParsing -Uri $entry.url -OutFile $download
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $download).Hash.ToLowerInvariant()
    if ($actual -ne $entry.sha256) { throw "Official $component checksum mismatch; downloaded file was not executed" }
    Move-Item -LiteralPath $download -Destination $destination -Force
    Write-Output "$component $($entry.version): verified $actual"
}
