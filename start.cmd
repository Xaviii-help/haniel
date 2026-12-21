@echo off
rem HANIEL: opens the desktop app (it starts HANIEL's server itself).
rem The old browser version is still available with: npm run dev
setlocal
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist electron-dist\main.cjs call npm run build:app
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
