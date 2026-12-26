param(
    [string]$MysqlExe = 'mysql',
    [string]$MysqldExe = 'mysqld',
    [string]$RedisExe = 'redis-server',
    [string]$JavaExe = 'java',
    [string]$NginxExe = '',
    [switch]$Offline,
    [switch]$SkipBuild,
    [switch]$Refresh,
    [switch]$Verify
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$env:INTEGRATION_MYSQL_EXE = $MysqlExe
$env:INTEGRATION_MYSQLD_EXE = $MysqldExe
$env:INTEGRATION_REDIS_EXE = $RedisExe
$env:INTEGRATION_JAVA_EXE = $JavaExe
if ($NginxExe) { $env:INTEGRATION_NGINX_EXE = $NginxExe }
Push-Location -LiteralPath $projectRoot
$previousApiBase = $env:VITE_API_BASE_URL
try {
    if (-not $SkipBuild) {
        $mavenOptions = @()
        $cache = Join-Path $projectRoot '.tools/m2'
        if (Test-Path -LiteralPath $cache) { $mavenOptions += "-Dmaven.repo.local=$cache" }
        if ($Offline) { $mavenOptions += '-o' }
        foreach ($module in @('server', 'workflow')) {
            $buildId = [guid]::NewGuid().ToString('N')
            $isolatedModule = Join-Path $projectRoot ".run/maintenance-network/build-source/$buildId/$module"
            New-Item -ItemType Directory -Force -Path $isolatedModule | Out-Null
            Copy-Item -LiteralPath "$module/pom.xml" -Destination (Join-Path $isolatedModule 'pom.xml') -Force
            Copy-Item -LiteralPath "$module/src" -Destination $isolatedModule -Recurse -Force
            & mvn.cmd @mavenOptions -f (Join-Path $isolatedModule 'pom.xml') package '-DskipTests'
            if ($LASTEXITCODE -ne 0) { throw "$module build failed" }
            $artifactDirectory = Join-Path $projectRoot ".run/maintenance-network/build/$module/target"
            New-Item -ItemType Directory -Force -Path $artifactDirectory | Out-Null
            Copy-Item -Path (Join-Path $isolatedModule 'target/*.jar') -Destination $artifactDirectory -Force
        }
        $frontendOutput = Join-Path $projectRoot '.run/maintenance-network/frontend-build'
        $env:VITE_API_BASE_URL = '/api/v1'
        & npm.cmd --prefix web run build -- --outDir $frontendOutput --emptyOutDir
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
    }
    if ($Refresh) { & node scripts/maintenance-test-env.cjs refresh }
    else { & node scripts/maintenance-test-env.cjs up }
    if ($LASTEXITCODE -ne 0) { throw 'Isolated test deployment failed' }
    if ($Verify) {
        & node scripts/verify-maintenance-network.cjs
        if ($LASTEXITCODE -ne 0) { throw 'Network verification failed' }
    }
} finally {
    $env:VITE_API_BASE_URL = $previousApiBase
    Pop-Location
}
