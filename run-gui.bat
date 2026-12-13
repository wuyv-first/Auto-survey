@echo off
cd /d "%~dp0\.."
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js not found. Please run scripts\setup.bat first.
  pause
  exit /b 1
)
if not exist node_modules\playwright (
  echo Dependencies not installed. Running setup first ...
  call scripts\setup.bat
)
start "" http://localhost:7788
npm start
pause
