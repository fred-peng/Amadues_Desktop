$ErrorActionPreference = 'Continue'

trap {
  Write-Host ""
  Write-Host "[FATAL] $($_.Exception.Message)" -ForegroundColor Red
  Read-Host "按 Enter 关闭窗口" | Out-Null
  exit 1
}

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$log = Join-Path $root 'launcher.log'
$modeFile = Join-Path $root 'launch-mode.txt'
$appLogs = Join-Path $env:APPDATA 'amadeus-desktop\logs'
$buildOutput = Join-Path $root 'out\main\index.js'

# 关键：项目目录位于 DSH 打过「低完整性」标签的树里，
# Chromium 在低完整性路径上会以 0x80000003 / 0xFFFF7003 自杀。
# 因此把运行时镜像到 LOCALAPPDATA（正常中等完整性）再启动。
$runRoot = Join-Path $env:LOCALAPPDATA 'AmadeusRun'

function Write-Step([string]$msg, [string]$color = 'Gray') {
    $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $msg
    Write-Host $line -ForegroundColor $color
    try { Add-Content -Path $log -Value $line -Encoding UTF8 } catch { }
}

function Stop-Launcher([int]$code) {
    Write-Host ""
    Read-Host "按 Enter 关闭窗口" | Out-Null
    exit $code
}

function Test-Robocopy($code, [string]$what) {
    if ($code -ge 8) {
        Write-Step "$what 失败（robocopy 退出码 $code）" 'Red'
        Stop-Launcher 1
    }
}

Write-Host "============================================" -ForegroundColor DarkRed
Write-Host "  Amadeus Desktop" -ForegroundColor White
Write-Host "============================================" -ForegroundColor DarkRed
Write-Host ""

if (-not (Test-Path (Join-Path $root 'node_modules\electron\dist\electron.exe'))) {
    Write-Step "依赖未安装" 'Red'
    Write-Step "请先在本目录运行：npm install" 'Yellow'
    Stop-Launcher 1
}

if (-not (Test-Path $buildOutput)) {
    Write-Step "首次运行，正在构建（可能需要十几秒）…" 'Yellow'
    & npm run build 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Step "构建失败，详见 $log" 'Red'
        Stop-Launcher 1
    }
    Write-Step "构建完成" 'Green'
}

# ---------------- 运行时镜像 ----------------

Write-Step "准备运行目录：$runRoot"
New-Item -ItemType Directory -Force -Path $runRoot | Out-Null
Copy-Item (Join-Path $root 'package.json') -Destination $runRoot -Force

$dstOut = Join-Path $runRoot 'out'
robocopy (Join-Path $root 'out') $dstOut /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
Test-Robocopy $LASTEXITCODE '同步 out/'

$dstModules = Join-Path $runRoot 'node_modules'
$dstExe = Join-Path $dstModules 'electron\dist\electron.exe'
if (-not (Test-Path $dstExe)) {
    Write-Step "首次准备运行环境，复制依赖约 300MB（1~2 分钟，只做一次）…" 'Yellow'
    robocopy (Join-Path $root 'node_modules') $dstModules /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    Test-Robocopy $LASTEXITCODE '复制依赖'
    Write-Step "运行环境准备完成" 'Green'
}

# ---------------- 启动 ----------------

# 理论上镜像目录已经正常，但保留降级链，兼容其它环境的同类问题
$modes = @('', '--disable-gpu-sandbox', '--no-sandbox', '--no-sandbox --disable-gpu')
if (Test-Path $modeFile) {
    $saved = (Get-Content $modeFile -Raw -ErrorAction SilentlyContinue)
    if ($saved) { $saved = $saved.Trim() }
    if ($saved) {
        Write-Step "使用上次成功的启动模式：'$saved'" 'Cyan'
        $modes = @($saved) + @($modes | Where-Object { $_ -ne $saved })
    }
}

$stdout = Join-Path $root 'launcher-stdout.txt'
$stderr = Join-Path $root 'launcher-stderr.txt'

$worked = $null
$lastCode = $null

foreach ($mode in $modes) {
    $label = if ($mode) { $mode } else { '默认沙箱' }
    Write-Step "尝试启动：$label" 'Cyan'

    $argList = @()
    if ($mode) { $argList += $mode.Split(' ', [System.StringSplitOptions]::RemoveEmptyEntries) }
    $argList += '.'

    Remove-Item $stdout, $stderr -ErrorAction SilentlyContinue

    try {
        $proc = Start-Process -FilePath $dstExe -WorkingDirectory $runRoot -ArgumentList $argList `
            -PassThru -Wait -NoNewWindow -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $lastCode = $proc.ExitCode
    } catch {
        Write-Step "  启动进程失败：$($_.Exception.Message)" 'Red'
        $lastCode = -1
        Add-Content -Path $log -Value $_.Exception.ToString() -Encoding UTF8 -ErrorAction SilentlyContinue
        continue
    }

    Write-Step ("退出码：{0}" -f $lastCode)

    if (Test-Path $stdout) {
        Get-Content $stdout -Tail 30 -ErrorAction SilentlyContinue | Add-Content $log -Encoding UTF8
    }
    if (Test-Path $stderr) {
        Get-Content $stderr -Tail 30 -ErrorAction SilentlyContinue | Add-Content $log -Encoding UTF8
    }

    if ($lastCode -eq 0) {
        $worked = $mode
        break
    }

    switch ($lastCode) {
        -2147483645 { Write-Step "  Chromium 沙箱拒绝（STATUS_BREAKPOINT），继续降级…" 'Yellow' }
        -36861      { Write-Step "  crashpad 未注册（0xFFFF7003），通常意味着路径/权限仍受限，继续降级…" 'Yellow' }
        default     { Write-Step "  退出码异常，继续降级…" 'Yellow' }
    }
}

if ($null -eq $worked) {
    Write-Host ""
    Write-Step "所有启动模式均失败，最后一次退出码：$lastCode" 'Red'
    Write-Step "完整输出：$log" 'Yellow'
    if (Test-Path $appLogs) { Write-Step "应用日志：$appLogs" 'Yellow' }
    Write-Host ""
    Write-Host "----- launcher.log 尾部 -----" -ForegroundColor DarkGray
    Get-Content $log -Tail 30 -Encoding UTF8 -ErrorAction SilentlyContinue |
        ForEach-Object { Write-Host $_ -ForegroundColor DarkGray }
    Stop-Launcher 1
}

Set-Content -Path $modeFile -Value $worked -Encoding ASCII
$modeLabel = '默认沙箱'
if ($worked) { $modeLabel = $worked }
Write-Host ""
Write-Step "启动成功，使用模式：'$modeLabel'" 'Green'
Write-Step "运行目录：$runRoot"
Write-Step "启动器日志：$log"

if (Test-Path $appLogs) {
    $latest = Get-ChildItem (Join-Path $appLogs '*.log') -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($latest) {
        Write-Step "应用日志：$($latest.FullName)"
        Write-Host ""
        Write-Host "----- 应用日志尾部 -----" -ForegroundColor DarkGray
        Get-Content $latest.FullName -Tail 20 -Encoding UTF8 -ErrorAction SilentlyContinue |
            ForEach-Object { Write-Host $_ -ForegroundColor DarkGray }
    }
}

Stop-Launcher 0
