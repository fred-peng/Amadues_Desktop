@echo off
setlocal
cd /d "%~dp0"

set "LOG=%~dp0launcher.log"
set "APPDIR=%APPDATA%\amadeus-desktop"
echo. >> "%LOG%"
echo ===== %DATE% %TIME% ===== >> "%LOG%"

echo ============================================
echo   Amadeus Desktop
echo ============================================
echo.

if not exist "node_modules\electron\dist\electron.exe" (
  echo [ERROR] Dependencies missing.
  echo         Run: npm install
  echo [ERROR] dependencies missing >> "%LOG%"
  goto :fail
)

if not exist "out\main\index.js" (
  echo [INFO] First run, building...
  call npm run build >> "%LOG%" 2>&1
  if errorlevel 1 (
    echo [ERROR] Build failed.
    goto :fail
  )
)

set "ELECTRON_ENABLE_LOGGING=1"
echo [INFO] Starting... (this window stays open until the app exits)
echo.

"node_modules\electron\dist\electron.exe" . >> "%LOG%" 2>&1
set "CODE=%ERRORLEVEL%"

echo.
echo [INFO] App exited with code %CODE%
echo [INFO] Launcher log: %LOG%

if not "%CODE%"=="0" goto :fail

if exist "%APPDIR%\logs" (
  echo [INFO] App logs: %APPDIR%\logs
  for /f "delims=" %%f in ('dir /b /o-d "%APPDIR%\logs\*.log" 2^>nul') do (
    echo.
    echo ----- last lines of %%f -----
    powershell -NoProfile -Command "Get-Content -Encoding UTF8 -Tail 25 '%APPDIR%\logs\%%f'"
    goto :done
  )
)

:done
echo.
pause
exit /b 0

:fail
echo.
echo [HINT] Full output was written to:
echo        %LOG%
if exist "%APPDIR%\logs" echo [HINT] App logs: %APPDIR%\logs
echo.
echo ----- tail of launcher.log -----
powershell -NoProfile -Command "if (Test-Path '%LOG%') { Get-Content -Encoding UTF8 -Tail 40 '%LOG%' }"
echo.
pause
exit /b 1
