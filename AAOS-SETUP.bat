@echo off
setlocal EnableExtensions
title Adaptive Automation OS - Setup Center
color 0B
:MENU
cls
echo.
echo  ==========================================================
echo              ADAPTIVE AUTOMATION OS
echo                   SETUP CENTER
echo  ==========================================================
echo.
echo   Install optional components on this Windows computer
echo.
echo    [1] Install OCR language models (English / Hindi / more)
echo    [2] Install Ollama local AI application
echo    [3] Open AAOS data and model folder
echo    [4] Check setup prerequisites
echo    [0] Exit
echo.
choice /C 12340 /N /M "Select an option: "
if errorlevel 5 goto END
if errorlevel 4 goto CHECK
if errorlevel 3 goto FOLDER
if errorlevel 2 goto OLLAMA
if errorlevel 1 goto OCR

:OCR
cls
echo AAOS LOCAL OCR MODEL INSTALLER
echo Models download directly to this computer. Documents are not uploaded.
echo Languages: eng English, hin Hindi, deu German, fra French, spa Spanish
echo.
set /p "LANGS=Enter language codes separated by + (default eng): "
if not defined LANGS set "LANGS=eng"
set "AAOS_OCR_LANGS=%LANGS%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $codes=$env:AAOS_OCR_LANGS.Split('+') | ForEach-Object { $_.Trim().ToLowerInvariant() }; $allowed=@('eng','hin','deu','fra','spa'); if($codes.Count -eq 0 -or ($codes | Where-Object { $_ -notin $allowed })) { throw 'Unsupported language code. Allowed: eng, hin, deu, fra, spa.' }; $dir=Join-Path $env:USERPROFILE '.aaos\tessdata'; New-Item -ItemType Directory -Force -Path $dir | Out-Null; foreach($code in $codes) { $dest=Join-Path $dir ($code+'.traineddata'); if(Test-Path $dest) { Write-Host ('[SKIP] '+$code+' already exists: '+$dest); continue }; $tmp=$dest+'.download'; $url='https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/'+$code+'.traineddata'; Write-Host ('[DOWNLOAD] '+$code+' from '+$url); Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing; if((Get-Item $tmp).Length -lt 100000) { Remove-Item $tmp -Force; throw ('Downloaded model is unexpectedly small: '+$code) }; Move-Item $tmp $dest; Write-Host ('[OK] Installed '+$code+' ('+[math]::Round((Get-Item $dest).Length/1MB,2)+' MB)') }; Write-Host ''; Write-Host 'OCR model setup completed. Restart the AAOS local engine.'"
if errorlevel 1 (echo [ERROR] OCR setup failed. & pause & goto MENU)
echo.
echo [SUCCESS] OCR models ready. Restart the AAOS local engine.
pause
goto MENU

:OLLAMA
cls
where winget >nul 2>nul
if errorlevel 1 (
 echo [ERROR] winget not found. Install Ollama manually from https://ollama.com/download/windows
 pause
 goto MENU
)
where ollama >nul 2>nul
if not errorlevel 1 (
 echo [OK] Ollama is already installed.
 ollama --version
 pause
 goto MENU
)
echo This installs the official Ollama.Ollama package through winget.
choice /C YN /N /M "Continue with installation? [Y/N] "
if errorlevel 2 goto MENU
winget install --id Ollama.Ollama --exact --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 (echo [ERROR] Ollama installation failed.) else (echo [SUCCESS] Ollama installed. Open it once to finish setup.)
echo AI model downloads are separate because they can be several GB.
pause
goto MENU

:FOLDER
if not exist "%USERPROFILE%\.aaos" mkdir "%USERPROFILE%\.aaos"
start "" "%USERPROFILE%\.aaos"
goto MENU

:CHECK
cls
echo AAOS SETUP PREREQUISITE CHECK
echo.
where node >nul 2>nul
if errorlevel 1 (echo [MISSING] Node.js - install Node.js 22.16 or newer) else (node --version)
where npm >nul 2>nul
if errorlevel 1 (echo [MISSING] npm) else (npm --version)
where winget >nul 2>nul
if errorlevel 1 (echo [OPTIONAL] winget unavailable) else (echo [OK] Windows Package Manager available)
if exist "%USERPROFILE%\.aaos\tessdata\eng.traineddata" (echo [OK] English OCR model installed) else (echo [OPTIONAL] English OCR model not installed)
echo.
pause
goto MENU

:END
endlocal
exit /b 0
