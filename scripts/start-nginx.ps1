param([Parameter(Mandatory = $true)][string]$NginxExe)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$nginxPath = (Resolve-Path -LiteralPath $NginxExe).Path
$prefixPath = ($projectRoot -replace '\\', '/') + '/'
$runtimeRoot = Join-Path $projectRoot 'deploy/runtime'
foreach ($name in @('', 'client_temp', 'proxy_temp', 'fastcgi_temp', 'uwsgi_temp', 'scgi_temp')) {
    New-Item -ItemType Directory -Force -Path (Join-Path $runtimeRoot $name) | Out-Null
}
& $nginxPath -t -p $prefixPath -c 'deploy/nginx/nginx.conf' -e 'deploy/runtime/nginx-error.log'
if ($LASTEXITCODE -ne 0) { throw 'Nginx configuration validation failed' }
Start-Process -FilePath $nginxPath -ArgumentList @('-p', ('"' + $prefixPath + '"'), '-c', 'deploy/nginx/nginx.conf', '-e', 'deploy/runtime/nginx-error.log') -WorkingDirectory $projectRoot -WindowStyle Hidden
