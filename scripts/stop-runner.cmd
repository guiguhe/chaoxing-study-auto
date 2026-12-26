@echo off
chcp 65001 >nul
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'continue\.mjs|runner\.mjs|survey2\.mjs' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Output ('stopped ' + $_.ProcessId) }"
echo runner/continue stopped
