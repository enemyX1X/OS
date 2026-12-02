@echo off
cd /d "%~dp0apps\local-engine"
npm install
npm run dev
pause
