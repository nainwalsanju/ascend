# Builds the customer ZIP from an explicit list of files, so personal data can never slip in.
#   .\product\package.ps1 -Seller "Your name or company" -Support "support address or link"
param(
    [Parameter(Mandatory)][string]$Seller,
    [Parameter(Mandatory)][string]$Support
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content "$PSScriptRoot\VERSION" -Raw).Trim()
$name = "ascend-$version"
$dist = "$root\dist"
$stage = "$dist\$name"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force "$stage\services" | Out-Null

# Only files git tracks (or new ones it would track): never .env, databases, resumes or caches.
Push-Location $root
$files = git ls-files --cached --others --exclude-standard -- services/autopilot services/career-ops |
    Where-Object { $_ -notmatch '/tests/|AGENT\.md$|/Dockerfile$' -and (Test-Path $_) }
Pop-Location
foreach ($f in $files) {
    New-Item -ItemType Directory -Force (Split-Path "$stage\$f") | Out-Null
    Copy-Item "$root\$f" "$stage\$f"
}
foreach ($f in "docker-compose.yml", "start.cmd", "start.sh", "START-HERE.md", "LICENSE.txt", "THIRD-PARTY-NOTICES.md") {
    Copy-Item "$PSScriptRoot\$f" "$stage\$f"
}

$utf8 = New-Object System.Text.UTF8Encoding $false
# The cold-email module is not part of the product.
$docker = [IO.File]::ReadAllLines("$root\services\autopilot\Dockerfile") | Where-Object { $_ -notmatch 'outreach-engine' }
[IO.File]::WriteAllText("$stage\Dockerfile", ($docker -join "`n") + "`n", $utf8)
# pytest is only needed by the developer
$req = [IO.File]::ReadAllLines("$stage\services\autopilot\requirements.txt") | Where-Object { $_ -notmatch '^pytest' }
[IO.File]::WriteAllText("$stage\services\autopilot\requirements.txt", ($req -join "`n") + "`n", $utf8)

foreach ($f in "docker-compose.yml", "START-HERE.md", "LICENSE.txt", "start.sh") {
    $text = [IO.File]::ReadAllText("$stage\$f")
    $text = $text.Replace("__VERSION__", $version).Replace("__SELLER__", $Seller).Replace("__SUPPORT__", $Support)
    $text = $text.Replace("__YEAR__", (Get-Date).Year.ToString()).Replace("`r`n", "`n")
    [IO.File]::WriteAllText("$stage\$f", $text, $utf8)
}

# Last check: private network addresses, personal mailboxes, phone numbers and keys must not ship.
$leaks = Get-ChildItem $stage -Recurse -File |
    Select-String -Pattern '192\.168\.\d', '[\w.+-]+@gmail\.com', '\+91[ -]?\d{5}', 'AIza[\w-]{20}', 'C:\\Users' |
    Where-Object { -not $_.Line.Contains($Support) }
if ($leaks) { $leaks | ForEach-Object { Write-Host $_ }; throw "Personal data found; the package was not built." }

$zip = "$dist\$name.zip"
if (Test-Path $zip) { Remove-Item $zip }
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $dist $name
if ($LASTEXITCODE -ne 0) { throw "Could not write $zip" }
Write-Host "Built $zip ($([math]::Round((Get-Item $zip).Length / 1KB)) KB, $((Get-ChildItem $stage -Recurse -File).Count) files)"
