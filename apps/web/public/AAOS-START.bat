@echo off
setlocal EnableExtensions
title AAOS START - Update and launch

echo.
echo  ==========================================
echo       ADAPTIVE AUTOMATION OS - START
echo  ==========================================
echo.

set "REPO=C:\Users\DELL\OneDrive\Desktop\adaptive-automation-os"
set "BRANCH=feat/visual-graph-workflows"
set "WEB_ORIGIN=https://os-tau-five.vercel.app"

if not exist "%REPO%\.git" (
  echo [ERROR] AAOS repository was not found at:
  echo %REPO%
  echo.
  echo Edit the REPO path near the top of this BAT file to match your folder.
  pause
  exit /b 1
)

where git >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Git was not found. Install Git for Windows, then try again.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Install Node.js 22.16 or newer.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Repair your Node.js installation.
  pause
  exit /b 1
)

echo [1/4] Updating AAOS source...
cd /d "%REPO%"
git fetch origin
if errorlevel 1 goto failed
git checkout "%BRANCH%"
if errorlevel 1 goto failed
git pull --ff-only origin "%BRANCH%"
if errorlevel 1 goto failed

echo.
echo [2/4] Checking Node.js version...
node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22 || (a===22 && b<16)){console.error('Node.js 22.16.0 or newer is required. Current: '+process.version);process.exit(1)}"
if errorlevel 1 goto failed

echo.
echo [3/4] Installing local-engine dependencies...
cd /d "%REPO%\apps\local-engine"
call npm install
if errorlevel 1 goto failed

echo.
echo [4/4] Checking local engine port 4317...
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"
if errorlevel 1 (
  echo [STOP] Port 4317 is already in use.
  echo Close the old AAOS Local Engine terminal, then run START again.
  pause
  exit /b 1
)

echo.
echo Update complete. Opening the AAOS Local Engine terminal...
start "AAOS Local Engine" cmd /k "cd /d ""%REPO%\apps\local-engine"" && set ""AAOS_WEB_ORIGIN=%WEB_ORIGIN%"" && npm start"
echo.
echo [SUCCESS] Engine terminal opened. Keep it running.
echo Return to the AAOS website and click Connect engine.
echo.
pause
exit /b 0

:failed
echo.
echo [ERROR] An update or setup step failed. Read the message above.
echo No existing process was terminated.
pause
exit /b 1
