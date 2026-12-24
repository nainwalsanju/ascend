@echo off
rem Builds (first time only) and starts Ascend, then opens the dashboard.
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
  echo Docker is not running. Install or start Docker Desktop, then run this again.
  echo https://www.docker.com/products/docker-desktop/
  pause
  exit /b 1
)
echo Starting Ascend. The first start downloads about 2 GB and can take 10 minutes or more.
docker compose up -d --build
if errorlevel 1 (
  echo Ascend could not be built. Check your internet connection, then run this again.
  pause
  exit /b 1
)
for /l %%i in (1,1,60) do (
  curl -sf http://127.0.0.1:8085/health >nul 2>&1 && goto ready
  timeout /t 2 /nobreak >nul
)
echo Ascend did not start. Run: docker compose logs
pause
exit /b 1
:ready
echo Ascend is running: http://127.0.0.1:8085
start "" http://127.0.0.1:8085
