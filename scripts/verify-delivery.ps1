param([string]$BaseUrl = 'http://127.0.0.1:8081')
$ErrorActionPreference = 'Stop'
$baseUri = [Uri]$BaseUrl
if (-not $baseUri.IsAbsoluteUri -or $baseUri.Scheme -notin @('http','https') -or $baseUri.Query -or $baseUri.Fragment -or $baseUri.AbsolutePath -ne '/') {
    throw 'BaseUrl must be an HTTP(S) origin, without path, query or fragment.'
}
$BaseUrl = $BaseUrl.TrimEnd('/')
Add-Type -AssemblyName System.Net.Http
$handler = [System.Net.Http.HttpClientHandler]::new()
$handler.AllowAutoRedirect = $false
$client = [System.Net.Http.HttpClient]::new($handler)
$client.Timeout = [TimeSpan]::FromSeconds(15)
$checks = 0
function Read-Response([string]$Path, [int]$ExpectedStatus) {
    $response = $client.GetAsync($BaseUrl + $Path).GetAwaiter().GetResult()
    try {
        if ([int]$response.StatusCode -ne $ExpectedStatus) { throw "$Path returned $([int]$response.StatusCode), expected $ExpectedStatus" }
        return [pscustomobject]@{ Body=$response.Content.ReadAsStringAsync().GetAwaiter().GetResult(); Type=$response.Content.Headers.ContentType.MediaType; Cache=[string]$response.Headers.CacheControl }
    } finally { $response.Dispose() }
}
function Assert-Condition([bool]$Condition, [string]$Description) {
    if (-not $Condition) { throw $Description }
    $script:checks++
    Write-Output "PASS $Description"
}
try {
    $health = Read-Response '/actuator/health' 200
    Assert-Condition (($health.Body | ConvertFrom-Json).status -eq 'UP') 'Backend storage health is UP'
    $entry = Read-Response '/index.html' 200
    Assert-Condition ($entry.Type -eq 'text/html' -and $entry.Body.Contains('id="app"')) 'Vue entry is served'
    Assert-Condition ($entry.Cache -match 'no-cache') 'Entry HTML revalidates after deployment'
    $assets = [regex]::Matches($entry.Body, '(?:src|href)="(/assets/[^"?]+\.(?:js|css))"')
    Assert-Condition ($assets.Count -gt 0) 'Entry references hashed JS/CSS assets'
    foreach ($match in $assets) {
        $path = $match.Groups[1].Value
        $asset = Read-Response $path 200
        Assert-Condition ($asset.Type -ne 'text/html' -and $asset.Body.Length -gt 0) "Static asset exists: $path"
    }
    foreach ($path in @('/login','/student/rooms','/student/reservations','/admin','/admin/students','/display/1')) {
        $page = Read-Response $path 200
        Assert-Condition ($page.Type -eq 'text/html' -and $page.Body.Contains('id="app"')) "SPA deep-link fallback: $path"
    }
    foreach ($path in @('/api/v1/auth/me','/api/v1/student/reservation-calendar','/api/v1/admin/statistics/summary','/api/v1/dictionaries/campuses')) {
        $result = Read-Response $path 401
        $body = $result.Body | ConvertFrom-Json
        Assert-Condition ($result.Type -eq 'application/json' -and $body.code -eq 10002 -and $body.PSObject.Properties.Name -contains 'data') "Anonymous access rejected with JSON: $path"
    }
    foreach ($path in @('/api/v1/delivery-check-no-such-route','/api/delivery-check-no-such-route')) {
        $result = Read-Response $path 404
        Assert-Condition ($result.Type -eq 'application/json' -and ($result.Body | ConvertFrom-Json).code -eq 10004) "Unknown API stays JSON: $path"
    }
    $display = Read-Response '/api/v1/display/rooms/9223372036854775807' 404
    Assert-Condition ($display.Type -eq 'application/json' -and ($display.Body | ConvertFrom-Json).code -eq 10004) 'Anonymous display lookup reaches resource validation'
    Write-Output "Delivery smoke checks passed: $checks. Read-only: no login, booking, initialization or configuration changes."
} finally { $client.Dispose(); $handler.Dispose() }
