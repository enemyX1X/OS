@echo off
cd /d "%~dp0apps\web"
npm install
npm run dev
pause
