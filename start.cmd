@echo off
rem HANIEL: starts the HANIEL server if needed, then opens the amber core.
setlocal
cd /d "%~dp0"

for /f %%c in ('curl -s -o nul -w "%%{http_code}" http://127.0.0.1:8000/health') do set CODE=%%c
if not "%CODE%"=="200" (
  echo Awakening HANIEL server...
  pushd "%~dp0.."
  uv run --extra desktop --extra voice haniel start
  popd
)

if not exist node_modules (
  echo Installing window files...
  call npm install
)

start "" http://127.0.0.1:5199
call npm run dev
