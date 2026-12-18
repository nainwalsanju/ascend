# ==============================================================================
# Ascend - Single End-to-End Test
#
# Exercises the complete pipeline against an isolated .e2e/ sandbox:
#   1. RenderCV compiles the master resume to a vector ATS PDF
#   2. Resume-Matcher audits ATS fit and writes interview prep
#   3. Career-Ops scrapes live boards and persists ranked jobs
#   4. Outreach-Engine drafts emails (delivery hard-disabled)
#   5. Dashboard boots, serves APIs, and records open telemetry
#
# The real tracker DB, resume output, and outreach history are never touched.
#
# Usage:
#   .\run_e2e.ps1              # full run
#   .\run_e2e.ps1 -SkipBuild   # reuse existing images
# ==============================================================================

[CmdletBinding()]
param(
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$script:Passed = 0
$script:Failed = 0
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$composeFile = "docker-compose.e2e.yml"
$e2eDir = Join-Path $root ".e2e"
$reportDir = Join-Path $e2eDir "resume/reports"
$dashboardUrl = "http://127.0.0.1:18085"

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "=== $Message ===" -ForegroundColor Cyan
}

function Assert-Check {
    param(
        [string]$Name,
        [bool]$Ok,
        [string]$Detail = ""
    )
    if ($Ok) {
        $script:Passed++
        Write-Host "  [PASS] $Name" -ForegroundColor Green
    }
    else {
        $script:Failed++
        Write-Host "  [FAIL] $Name $Detail" -ForegroundColor Red
    }
}

function Invoke-Compose {
    param([string[]]$Arguments)
    & docker compose -f $composeFile @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose $($Arguments -join ' ') exited with code $LASTEXITCODE"
    }
}

function Invoke-PythonInContainer {
    param(
        [string]$Service,
        [string]$Script
    )
    $output = $Script | & docker compose -f $composeFile run --rm -T --no-deps --entrypoint python $Service -
    $exitCode = $LASTEXITCODE
    return @{ ExitCode = $exitCode; Output = (($output | Out-String).Trim()) }
}

Write-Host ""
Write-Host "==================================================================" -ForegroundColor Magenta
Write-Host "        ASCEND - FULL END-TO-END TEST (ISOLATED SANDBOX)          " -ForegroundColor Magenta
Write-Host "==================================================================" -ForegroundColor Magenta

try {
    # -------------------------------------------------------------------------
    # Phase 0: isolated sandbox
    # -------------------------------------------------------------------------
    Write-Step "0/6  Preparing isolated sandbox (.e2e/)"
    if (Test-Path $e2eDir) {
        Remove-Item -LiteralPath $e2eDir -Recurse -Force
    }
    foreach ($sub in @("resume", "jobs", "tracker")) {
        New-Item -ItemType Directory -Path (Join-Path $e2eDir $sub) -Force | Out-Null
    }

    $masterResume = Join-Path $root "resume/master_resume.yaml"
    if (-not (Test-Path $masterResume)) {
        $masterResume = Join-Path $root "resume/master_resume.example.yaml"
    }
    Copy-Item -LiteralPath $masterResume -Destination (Join-Path $e2eDir "resume/master_resume.yaml")
    Copy-Item -Path (Join-Path $root "job_descriptions/*.md") -Destination (Join-Path $e2eDir "jobs") -Force
    if (Test-Path (Join-Path $root "tracker/discovered_jobs.json")) {
        Copy-Item -LiteralPath (Join-Path $root "tracker/discovered_jobs.json") -Destination (Join-Path $e2eDir "tracker/discovered_jobs.json")
    }
    Write-Host "  Seeded resume, $(@(Get-ChildItem (Join-Path $e2eDir 'jobs') -Filter *.md).Count) job descriptions, and local discovery cache."

    if (-not $SkipBuild) {
        Write-Step "Building all service images"
        Invoke-Compose @("build")
    }

    # -------------------------------------------------------------------------
    # Phase 1: RenderCV
    # -------------------------------------------------------------------------
    Write-Step "1/6  RenderCV - compile master resume"
    Invoke-Compose @("run", "--rm", "--no-deps", "rendercv-e2e")

    $pdf = Get-ChildItem (Join-Path $e2eDir "resume/rendercv_output") -Filter *.pdf -ErrorAction SilentlyContinue |
        Sort-Object Length -Descending |
        Select-Object -First 1
    Assert-Check "RenderCV produced a PDF" ($null -ne $pdf)
    Assert-Check "PDF is non-trivial (>20 KB)" ($null -ne $pdf -and $pdf.Length -gt 20000) "size=$($pdf.Length)"

    # -------------------------------------------------------------------------
    # Phase 2: ATS audit
    # -------------------------------------------------------------------------
    Write-Step "2/6  Resume-Matcher - ATS audit and interview prep"
    Invoke-Compose @("run", "--rm", "--no-deps", "resume-matcher-e2e")

    $atsReport = Join-Path $reportDir "ats_audit_report.md"
    $prepReport = Join-Path $reportDir "interview_defense_prep.md"
    Assert-Check "ATS audit report written" (Test-Path $atsReport)
    Assert-Check "Interview defense guide written" (Test-Path $prepReport)

    if (Test-Path $atsReport) {
        $atsText = Get-Content -LiteralPath $atsReport -Raw
        $pageMatch = [regex]::Match($atsText, '\(`(\d+)` pages')
        if ($pageMatch.Success) {
            $pages = [int]$pageMatch.Groups[1].Value
            Assert-Check "Resume renders as 2 pages" ($pages -eq 2) "found $pages page(s)"
        }
        else {
            Assert-Check "PDF page count present in ATS report" $false
        }

        $scoreMatch = [regex]::Match($atsText, 'Overall ATS Compatibility Score:\*\*\s*`?([0-9.]+)%')
        if ($scoreMatch.Success) {
            Write-Host "  [INFO] Overall ATS compatibility: $($scoreMatch.Groups[1].Value)% (benchmark 85.0%)" -ForegroundColor Yellow
        }
    }

    # -------------------------------------------------------------------------
    # Phase 3: Career-Ops
    # -------------------------------------------------------------------------
    Write-Step "3/6  Career-Ops - scrape and rank live roles"
    Invoke-Compose @("run", "--rm", "--no-deps", "career-ops-e2e")

    $dbCheck = @'
import sqlite3, sys
c = sqlite3.connect("/app/data/career_tracker.db")
jobs = c.execute("select count(*) from jobs").fetchone()[0]
evals = c.execute("select count(*) from job_evaluations").fetchone()[0]
top = c.execute("select count(*) from job_evaluations where final_score >= 4.0").fetchone()[0]
print(f"jobs={jobs} evaluations={evals} high_fit={top}")
sys.exit(0 if jobs > 0 and evals > 0 else 1)
'@
    $dbResult = Invoke-PythonInContainer -Service "career-ops-e2e" -Script $dbCheck
    Assert-Check "Career-Ops persisted ranked jobs" ($dbResult.ExitCode -eq 0) $dbResult.Output
    if ($dbResult.Output) { Write-Host "  [INFO] $($dbResult.Output)" -ForegroundColor Gray }

    # -------------------------------------------------------------------------
    # Phase 4: Outreach drafts
    # -------------------------------------------------------------------------
    Write-Step "4/6  Outreach-Engine - draft emails (delivery disabled)"
    Invoke-Compose @("run", "--rm", "--no-deps", "dashboard-e2e", "python", "pipeline.py")

    $outreachReport = Join-Path $e2eDir "tracker/reports/outreach_pipeline.md"
    $answersReport = Join-Path $e2eDir "tracker/reports/application_answers.md"
    Assert-Check "Outreach pipeline report written" (Test-Path $outreachReport)
    Assert-Check "Application answers report written" (Test-Path $answersReport)

    if (Test-Path $outreachReport) {
        $outreachText = Get-Content -LiteralPath $outreachReport -Raw
        Assert-Check "Outreach ran in SAFE DRAFT (DRY_RUN) mode" ($outreachText -match 'SAFE DRAFT \(DRY_RUN\)')
    }

    $outreachCheck = @'
import sqlite3, sys
c = sqlite3.connect("/app/data/career_tracker.db")
logs = c.execute("select count(*) from outreach_logs").fetchone()[0]
sent = c.execute("select count(*) from outreach_logs where status in ('sent','opened','replied')").fetchone()[0]
print(f"outreach_logs={logs} sent={sent}")
sys.exit(0 if logs > 0 and sent == 0 else 1)
'@
    $outreachResult = Invoke-PythonInContainer -Service "dashboard-e2e" -Script $outreachCheck
    Assert-Check "Outreach drafts persisted with zero sends" ($outreachResult.ExitCode -eq 0) $outreachResult.Output
    if ($outreachResult.Output) { Write-Host "  [INFO] $($outreachResult.Output)" -ForegroundColor Gray }

    # -------------------------------------------------------------------------
    # Phase 5: Dashboard + telemetry
    # -------------------------------------------------------------------------
    Write-Step "5/6  Dashboard - boot API and verify telemetry"
    Invoke-Compose @("up", "-d", "dashboard-e2e")

    $healthy = $false
    for ($i = 0; $i -lt 45; $i++) {
        try {
            $health = Invoke-RestMethod -Uri "$dashboardUrl/health" -TimeoutSec 2
            if ($health.status -eq "healthy") {
                $healthy = $true
                break
            }
        }
        catch {
            Start-Sleep -Milliseconds 1000
        }
    }
    Assert-Check "Dashboard /health is healthy" $healthy

    if ($healthy) {
        try {
            $stats = Invoke-RestMethod -Uri "$dashboardUrl/api/stats" -TimeoutSec 10
            Assert-Check "/api/stats responds" ($null -ne $stats)
            Assert-Check "Stats report ranked jobs" ($stats.jobs_total -gt 0) "jobs_total=$($stats.jobs_total)"
            Assert-Check "Stats report outreach drafts" ($stats.total_outreach -gt 0) "total_outreach=$($stats.total_outreach)"
            Assert-Check "Delivery provider is dry_run" ($stats.delivery_provider -eq "dry_run") "provider=$($stats.delivery_provider)"
        }
        catch {
            Assert-Check "/api/stats responds" $false $_.Exception.Message
        }

        try {
            $jobsApi = Invoke-RestMethod -Uri "$dashboardUrl/api/jobs?min_score=3.5&limit=5" -TimeoutSec 10
            Assert-Check "/api/jobs returns ranked roles" ($jobsApi.count -gt 0) "count=$($jobsApi.count)"
        }
        catch {
            Assert-Check "/api/jobs returns ranked roles" $false $_.Exception.Message
        }

        try {
            $page = Invoke-WebRequest -Uri "$dashboardUrl/" -TimeoutSec 10 -UseBasicParsing
            Assert-Check "Dashboard HTML renders" ($page.StatusCode -eq 200 -and $page.Content -match "Ascend")
        }
        catch {
            Assert-Check "Dashboard HTML renders" $false $_.Exception.Message
        }

        # Open-tracking pixel must increment open_count without marking the draft sent.
        $tidResult = Invoke-PythonInContainer -Service "dashboard-e2e" -Script @'
import sqlite3
c = sqlite3.connect("/app/data/career_tracker.db")
row = c.execute("select tracking_id from outreach_logs order by id limit 1").fetchone()
print(row[0] if row else "")
'@
        $trackingId = ($tidResult.Output -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 1)
        $trackingId = "$trackingId".Trim()
        if ($trackingId) {
            try {
                $pixel = Invoke-WebRequest -Uri "$dashboardUrl/t/o/$trackingId" -TimeoutSec 10 -UseBasicParsing
                Assert-Check "Tracking pixel served" ($pixel.StatusCode -eq 200)
            }
            catch {
                Assert-Check "Tracking pixel served" $false $_.Exception.Message
            }

            $openCheck = @"
import sqlite3, sys
c = sqlite3.connect("/app/data/career_tracker.db")
row = c.execute("select open_count, status from outreach_logs where tracking_id=?", ("$trackingId",)).fetchone()
print(f"open_count={row[0] if row else 'missing'} status={row[1] if row else 'missing'}")
sys.exit(0 if row and row[0] > 0 else 1)
"@
            $openResult = Invoke-PythonInContainer -Service "dashboard-e2e" -Script $openCheck
            Assert-Check "Open telemetry recorded" ($openResult.ExitCode -eq 0) $openResult.Output
            Assert-Check "Draft was not marked as sent" ($openResult.Output -notmatch 'status=(sent|opened|replied)') $openResult.Output
        }
        else {
            Assert-Check "Outreach tracking ID available" $false
        }
    }

    # -------------------------------------------------------------------------
    # Phase 6: summary
    # -------------------------------------------------------------------------
    Write-Step "6/6  Summary"
    Write-Host "  Artifacts: $e2eDir" -ForegroundColor Gray
    Write-Host "  Passed: $script:Passed" -ForegroundColor Green
    Write-Host "  Failed: $script:Failed" -ForegroundColor $(if ($script:Failed -gt 0) { "Red" } else { "Gray" })
}
catch {
    $script:Failed++
    Write-Host ""
    Write-Host "[E2E ABORT] $($_.Exception.Message)" -ForegroundColor Red
}
finally {
    Write-Host ""
    Write-Host "Stopping E2E dashboard..." -ForegroundColor DarkGray
    & cmd /c "docker compose -f $composeFile down --remove-orphans >nul 2>&1" | Out-Null
}

Write-Host ""
if ($script:Failed -gt 0) {
    Write-Host "RESULT: FAIL ($script:Failed failed, $script:Passed passed)" -ForegroundColor Red
    [Environment]::Exit(1)
}
Write-Host "RESULT: PASS ($script:Passed checks)" -ForegroundColor Green
[Environment]::Exit(0)
