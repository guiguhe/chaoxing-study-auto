@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
set "HERE=%~dp0"
set "WORK=%HERE%..\work"

rem --- 1) Edge 必须带 CDP + 反降速参数运行 ---
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:9222/json/version -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo Edge CDP 未在监听，正在启动 Edge ...
  set "EDGE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
  if not exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" set "EDGE=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
  start "" "!EDGE!" --remote-debugging-port=9222 --remote-allow-origins=* --no-first-run --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling --user-data-dir="%LOCALAPPDATA%\Microsoft\Edge\User Data" --profile-directory=Default https://i.chaoxing.com/base
  powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){ try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:9222/json/version -TimeoutSec 2 | Out-Null; exit 0 } catch { Start-Sleep 1 } }; exit 1"
  if errorlevel 1 (
    echo CDP 仍未就绪：可能有旧 Edge 进程占用同一配置，关闭 Edge 后重试 ...
    taskkill /f /im msedge.exe >nul 2>&1
    ping -n 4 127.0.0.1 >nul
    start "" "!EDGE!" --remote-debugging-port=9222 --remote-allow-origins=* --no-first-run --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling --user-data-dir="%LOCALAPPDATA%\Microsoft\Edge\User Data" --profile-directory=Default https://i.chaoxing.com/base
    powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){ try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:9222/json/version -TimeoutSec 2 | Out-Null; exit 0 } catch { Start-Sleep 1 } }; exit 1"
    if errorlevel 1 goto :fail
  )
)

rem --- 2) 统计文件缺失就先 survey + census ---
set "NEED=0"
if not exist "%WORK%\survey2.json" set "NEED=1"
if not exist "%WORK%\census.json" set "NEED=1"
if "%NEED%"=="1" (
  echo [1/2] survey2 ...
  node "%HERE%survey2.mjs"
  if errorlevel 1 goto :fail
  echo [2/2] census ...
  node "%HERE%census.mjs"
)

rem --- 3) 起 keep-visible 守护（防止最小化把视频暂停） ---
powershell -NoProfile -Command "$c=(Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -match 'keep-visible' } | Measure-Object).Count; if ($c -eq 0) { Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','%HERE%keep-visible.ps1' -WindowStyle Hidden; Write-Output 'keep-visible watcher started' } else { Write-Output 'keep-visible watcher already running' }"

rem --- 4) 起 continue 守护（已有就不重复起；启动前清掉上次留下的锁） ---
powershell -NoProfile -Command "$c=(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'continue\.mjs' } | Measure-Object).Count; if ($c -eq 0) { Remove-Item (Join-Path '%WORK%' 'continue.lock'),(Join-Path '%WORK%' 'runner.lock') -ErrorAction SilentlyContinue; Start-Process -FilePath 'node' -ArgumentList '\"%HERE%continue.mjs\"' -WindowStyle Hidden; Write-Output 'continue loop started' } else { Write-Output 'continue loop already running' }"
echo done - log: %WORK%\runner.log
goto :eof

:fail
echo 初始化失败，请检查 Edge 是否已登录学习通 (i.chaoxing.com/base) 以及 9222 端口
exit /b 1
