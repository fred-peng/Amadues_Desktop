@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

set "LOG=%~dp0launcher.log"
set "APPDIR=%APPDATA%\amadeus-desktop"
set "MODE_FILE=%~dp0launch-mode.txt"
set "EXE=node_modules\electron\dist\electron.exe"

echo ============================================
echo   Amadeus Desktop
echo ============================================
echo.

if not exist "%EXE%" (
  echo [ERROR] Dependencies missing. Run: npm install
  goto :fail
)

if not exist "out\main\index.js" (
  echo [INFO] First run, building...
  call npm run build >> "%LOG%" 2>&1
  if errorlevel 1 (
    echo [ERROR] Build failed. See launcher.log
    goto :fail
  )
)

if exist "%MODE_FILE%" (
  set /p SAVED=<"%MODE_FILE%"
)
if defined SAVED (
  echo [INFO] Using saved launch mode: "!SAVED!"
  call :try "!SAVED!"
  if "!CODE!"=="0" goto :ok
  echo [WARN] Saved mode failed with !CODE!, re-detecting...
  set "SAVED="
)

rem Chromium 沙箱在部分 Windows 版本上会崩溃(0x80000003)，
rem 逐级放宽，找到能跑的那一档并记住它。
call :try ""
if "!CODE!"=="0" goto :save_and_ok

call :try "--disable-gpu-sandbox"
if "!CODE!"=="0" goto :save_and_ok

call :try "--no-sandbox"
if "!CODE!"=="0" goto :save_and_ok

call :try "--no-sandbox --disable-gpu"
if "!CODE!"=="0" goto :save_and_ok

echo.
echo [ERROR] All launch modes failed. Last exit code: !CODE!
goto :fail

:save_and_ok
> "%MODE_FILE%" echo !LAST_ARGS!
goto :ok

:ok
echo.
if "!LAST_ARGS!"=="" (
  echo [INFO] Launched with default sandbox settings.
) else (
  echo [INFO] Launched with: !LAST_ARGS!
)
echo [INFO] Launcher log: %LOG%
if exist "%APPDIR%\logs" echo [INFO] App logs:    %APPDIR%\logs

if exist "%APPDIR%\logs" (
  for /f "delims=" %%f in ('dir /b /o-d "%APPDIR%\logs\*.log" 2^>nul') do (
    echo.
    echo ----- last lines of %%f -----
    powershell -NoProfile -Command "Get-Content -Encoding UTF8 -Tail 20 '%APPDIR%\logs\%%f'"
    goto :tail_done
  )
)
:tail_done
echo.
pause
exit /b 0

:fail
echo.
echo [HINT] Full output: %LOG%
if exist "%APPDIR%\logs" echo [HINT] App logs:   %APPDIR%\logs
echo.
echo ----- tail of launcher.log -----
powershell -NoProfile -Command "if (Test-Path '%LOG%') { Get-Content -Encoding UTF8 -Tail 40 '%LOG%' }"
echo.
pause
exit /b 1

:try
set "LAST_ARGS=%~1"
echo.
echo [INFO] Trying: electron !LAST_ARGS! .
echo ---------- !LAST_ARGS! ---------- >> "%LOG%"
"%EXE%" !LAST_ARGS! . >> "%LOG%" 2>&1
set "CODE=!ERRORLEVEL!"
echo [INFO] Exit code: !CODE!
exit /b 0
