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
call "%~dp0installers\install-ocr-models.bat"
pause
goto MENU
:OLLAMA
call "%~dp0installers\install-ollama.bat"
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
if errorlevel 1 (echo [OPTIONAL] winget unavailable; Ollama can be installed manually) else (echo [OK] Windows Package Manager available)
if exist "%USERPROFILE%\.aaos\tessdata\eng.traineddata" (echo [OK] English OCR model installed) else (echo [OPTIONAL] English OCR model not installed)
echo.
pause
goto MENU
:END
endlocal
exit /b 0
