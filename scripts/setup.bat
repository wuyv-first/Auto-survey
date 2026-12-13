@echo off
cd /d "%~dp0\.."

echo ==^> auto-survey one-click setup (Windows)
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [1/3] Node.js not found. Trying to install Node LTS via winget ...
  where winget >nul 2>&1
  if errorlevel 1 (
    echo   winget not found. Please install Node LTS manually: https://nodejs.cn/
    echo   then double-click this file again.
    pause
    exit /b 1
  )
  winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
  if errorlevel 1 (
    echo   winget install failed. Please install Node manually: https://nodejs.cn/
    pause
    exit /b 1
  )
  echo   Node installed. Reloading PATH ...
  set "PATH=%PATH%;%ProgramFiles%\nodejs\"
)
node -e "if(process.versions.node.split('.')[0]<16){console.error('Node too old, need >=16');process.exit(1)}" 2>nul
if errorlevel 1 (
  echo   Node too old ^(need >= 16^). Upgrade: https://nodejs.cn/
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo [1/3] Node: %%v  OK

node scripts\setup.js
if errorlevel 1 ( echo. & echo Setup failed, see messages above. & pause & exit /b 1 )

echo.
echo ==^> Done. Double-click run-gui.bat to start GUI, or run: npm start
pause
