@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules\.bin\vite.cmd" (
  echo RTG GEAR X needs its local packages before it can start.
  echo Open this folder in a terminal and run: pnpm install
  echo Then double-click this file again.
  pause
  exit /b 1
)

start "RTG GEAR X Local Preview" /min cmd.exe /c ""%~dp0node_modules\.bin\vite.cmd" --host 127.0.0.1 --port 5174 --strictPort"
powershell.exe -NoProfile -Command "Start-Sleep -Seconds 3"
start "" "http://127.0.0.1:5174/?preview=1"

endlocal
