@echo off
rem Keep this file ASCII-only. Non-ASCII bytes are parsed with the OEM code page
rem before chcp takes effect and can corrupt the following lines.
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js first.
  pause
  exit /b 1
)

node "%~dp0scripts\launch.mjs"
set "CODE=%ERRORLEVEL%"

if not "%CODE%"=="0" (
  echo.
  echo [ERROR] Launcher exited with code %CODE%
  echo [HINT] See launcher.log for details.
  pause
)

exit /b %CODE%
