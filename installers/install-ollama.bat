@echo off
setlocal EnableExtensions
title AAOS - Install Ollama
color 0B
echo.
echo  ==========================================================
echo              AAOS LOCAL AI INSTALLER
echo  ==========================================================
echo.
where winget >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Windows Package Manager winget was not found.
  echo Install Ollama manually from https://ollama.com/download/windows
  echo Then reopen this setup tool.
  exit /b 1
)
where ollama >nul 2>nul
if not errorlevel 1 (
  echo [OK] Ollama is already installed.
  ollama --version
  exit /b 0
)
echo This will install the Ollama Windows application using winget.
echo Review the package source and accept the installation when prompted.
echo.
choice /C YN /N /M "Continue with Ollama installation? [Y/N] "
if errorlevel 2 exit /b 0
winget install --id Ollama.Ollama --exact --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
  echo.
  echo [ERROR] Ollama installation did not complete.
  exit /b 1
)
echo.
echo [SUCCESS] Ollama application installed.
echo Open Ollama once, then use its model setup to download a model.
echo Model downloads can be large and are not started automatically.
exit /b 0
