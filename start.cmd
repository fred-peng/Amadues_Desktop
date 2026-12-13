@echo off
rem 控制台用 UTF-8，否则 Node 输出的中文会变成乱码
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js first.
  pause
  exit /b 1
)

node "%~dp0scripts\launch.mjs"
exit /b %ERRORLEVEL%
