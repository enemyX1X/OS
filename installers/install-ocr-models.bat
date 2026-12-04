@echo off
setlocal EnableExtensions
title AAOS - Install OCR Language Models
color 0B
echo.
echo  ==========================================================
echo             AAOS LOCAL OCR MODEL INSTALLER
echo  ==========================================================
echo.
echo  Models are downloaded directly to this computer.
echo  OCR processing remains local; no document is uploaded.
echo.
echo  Available language codes:
echo    eng = English
echo    hin = Hindi
echo    deu = German
echo    fra = French
echo    spa = Spanish
echo.
set /p "LANGS=Enter language codes separated by + (default eng): "
if not defined LANGS set "LANGS=eng"
set "AAOS_OCR_LANGS=%LANGS%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $codes=$env:AAOS_OCR_LANGS.Split('+') | ForEach-Object { $_.Trim().ToLowerInvariant() }; $allowed=@('eng','hin','deu','fra','spa'); if($codes.Count -eq 0 -or ($codes | Where-Object { $_ -notin $allowed })) { throw 'Unsupported language code. Allowed: eng, hin, deu, fra, spa.' }; $dir=Join-Path $env:USERPROFILE '.aaos\tessdata'; New-Item -ItemType Directory -Force -Path $dir | Out-Null; foreach($code in $codes) { $dest=Join-Path $dir ($code+'.traineddata'); if(Test-Path $dest) { Write-Host ('[SKIP] '+$code+' already exists: '+$dest); continue }; $tmp=$dest+'.download'; $url='https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/'+$code+'.traineddata'; Write-Host ('[DOWNLOAD] '+$code+' from '+$url); Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing; if((Get-Item $tmp).Length -lt 100000) { Remove-Item $tmp -Force; throw ('Downloaded model is unexpectedly small: '+$code) }; Move-Item $tmp $dest; Write-Host ('[OK] Installed '+$code+' ('+[math]::Round((Get-Item $dest).Length/1MB,2)+' MB)') }; Write-Host ''; Write-Host 'OCR model setup completed. Restart the AAOS local engine.'"
if errorlevel 1 (
  echo.
  echo [ERROR] OCR model installation failed. See the PowerShell message above.
  exit /b 1
)
echo.
echo [SUCCESS] OCR language models are ready.
echo Restart AAOS local engine before using OCR.
exit /b 0
