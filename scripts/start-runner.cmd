@echo off
chcp 65001 >nul
setlocal
set "HERE=%~dp0"

rem --- 1) Edge 必须带 CDP + 反降速参数运行 ---
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:9222/json/version -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo Edge CDP 未在监听，正在启动 Edge ...
  start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --remote-debugging-port=9222 --remote-allow-origins=* --no-first-run --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling --user-data-dir="%LOCALAPPDATA%\Microsoft\Edge\User Data" --profile-directory=Default https://i.chaoxing.com/base
  timeout /t 8 >nul
)

rem --- 2) 没有统计文件就先 survey + census ---
if not exist "%HERE%..\work\census.json" (
  echo [1/2] survey2 ...
  node "%HERE%survey2.mjs"
  if errorlevel 1 goto :fail
  echo [2/2] census ...
  node "%HERE%census.mjs"
  if errorlevel 1 goto :fail
)

rem --- 3) 起 continue 守护（已有就不重复起） ---
powershell -NoProfile -Command "$c=(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'continue\.mjs' } | Measure-Object).Count; if ($c -eq 0) { Start-Process -FilePath 'node' -ArgumentList '\"%HERE%continue.mjs\"' -WindowStyle Hidden; Write-Output 'continue loop started' } else { Write-Output 'continue loop already running' }"
echo done - log: %HERE%..\work\runner.log
goto :eof

:fail
echo 初始化失败，请检查 Edge 是否已登录学习通 (i.chaoxing.com/base)
