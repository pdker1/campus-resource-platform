param([Parameter(Mandatory = $true)][string]$Release)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
if ([IO.Path]::GetFullPath($Release) -ne (Join-Path $project '.run/engineering-delivery/environments/demo/release').Replace('/', '\')) {
    throw 'Expected the local demo release directory'
}
$build = Join-Path $project ('.run/campus-demo/build-' + [guid]::NewGuid().ToString('N'))
$cache = Join-Path $project '.tools/m2'
$mavenArgs = @('-B', '-ntp', '-Dmaven.test.skip=true')
if (Test-Path -LiteralPath $cache) { $mavenArgs += "-Dmaven.repo.local=$cache" }

try {
    foreach ($module in @('server', 'workflow')) {
        $source = Join-Path $project $module
        $work = Join-Path $build $module
        $destination = if ($module -eq 'server') { Join-Path $Release 'm1' } else { Join-Path $Release 'workflow' }
        New-Item -ItemType Directory -Path "$work/src/main/resources", $destination -Force | Out-Null
        Copy-Item -LiteralPath "$source/pom.xml" -Destination $work
        Copy-Item -LiteralPath "$source/src/main/java" -Destination "$work/src/main" -Recurse
        Get-ChildItem -LiteralPath "$source/src/main/resources" |
            Where-Object { $_.Name -notin 'application-local.yml','application-local.yaml','application-local.properties' } |
            Copy-Item -Destination "$work/src/main/resources" -Recurse
        & mvn.cmd @mavenArgs -f "$work/pom.xml" package
        if ($LASTEXITCODE -ne 0) { throw "$module build failed" }
        $jars = @(Get-ChildItem -LiteralPath "$work/target" -Filter '*.jar')
        if ($jars.Count -ne 1) { throw "Expected one executable Jar for $module" }
        Copy-Item -LiteralPath $jars[0].FullName -Destination "$destination/app.jar" -Force
    }
    $env:VITE_API_BASE_URL = '/api/v1'
    & npm.cmd --prefix "$project/web" run build -- --outDir "$Release/web" --emptyOutDir
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
} finally {
    $buildParent = [IO.Path]::GetFullPath((Join-Path $project '.run/campus-demo'))
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($build)) -eq $buildParent -and (Test-Path -LiteralPath $build)) {
        Remove-Item -LiteralPath $build -Recurse -Force
    }
}
