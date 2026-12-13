@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================
echo   Amadeus Desktop
echo ========================================

if not exist "node_modules\electron\dist\electron.exe" (
  echo [错误] 依赖未安装，请先在本目录运行：npm install
  pause
  exit /b 1
)

if not exist "out\main\index.js" (
  echo [信息] 首次运行，正在构建...
  call npm run build
  if errorlevel 1 (
    echo [错误] 构建失败，请查看上面的输出
    pause
    exit /b 1
  )
)

echo 启动中...（窗口出现后本窗口会自动关闭）
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0
