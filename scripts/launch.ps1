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
$exe = Join-Path $root 'node_modules\electron\dist\electron.exe'
$modeFile = Join-Path $root 'launch-mode.txt'
$appLogs = Join-Path $env:APPDATA 'amadeus-desktop\logs'
$buildOutput = Join-Path $root 'out\main\index.js'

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

Write-Host "============================================" -ForegroundColor DarkRed
Write-Host "  Amadeus Desktop" -ForegroundColor White
Write-Host "============================================" -ForegroundColor DarkRed
Write-Host ""

if (-not (Test-Path $exe)) {
    Write-Step "依赖未安装：找不到 $exe" 'Red'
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

# 沙箱在部分 Windows 版本上会让 Chromium 以 0x80000003 自杀，
# 这里逐级放宽，找到能启动的那一档并记住。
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
        $proc = Start-Process -FilePath $exe -ArgumentList $argList -PassThru -Wait -NoNewWindow `
            -RedirectStandardOutput $stdout -RedirectStandardError $stderr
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

    if ($lastCode -eq -2147483645) {
        Write-Step "  该档被 Chromium 沙箱拒绝（STATUS_BREAKPOINT），继续降级…" 'Yellow'
    } else {
        Write-Step "  该档退出码异常，继续降级…" 'Yellow'
    }
}

if ($null -eq $worked) {
    Write-Host ""
    Write-Step "所有启动模式均失败，最后一次退出码：$lastCode" 'Red'
    Write-Step "完整输出：$log" 'Yellow'
    if (Test-Path $appLogs) { Write-Step "应用日志：$appLogs" 'Yellow' }
    Stop-Launcher 1
}

Set-Content -Path $modeFile -Value $worked -Encoding ASCII
$modeLabel = '默认沙箱'
if ($worked) { $modeLabel = $worked }
Write-Host ""
Write-Step "启动成功，使用模式：'$modeLabel'" 'Green'
Write-Step "启动器日志：$log"
if (Test-Path $appLogs) {
    $latest = Get-ChildItem (Join-Path $appLogs '*.log') -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($latest) {
        Write-Step "应用日志：$($latest.FullName)" 'Gray'
        Write-Host ""
        Write-Host "----- 应用日志尾部 -----" -ForegroundColor DarkGray
        Get-Content $latest.FullName -Tail 20 -Encoding UTF8 -ErrorAction SilentlyContinue |
            ForEach-Object { Write-Host $_ -ForegroundColor DarkGray }
    }
}

Stop-Launcher 0
