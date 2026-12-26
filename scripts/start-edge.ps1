# Launch Edge with CDP + anti-throttle flags.
# NOTE: must use Start-Process (CreateProcess) — `cmd start` / ShellExecute launches
# Edge with the flags visible in the command line but WITHOUT binding the debug port.
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path $edge)) { $edge = 'C:\Program Files\Microsoft\Edge\Application\msedge.exe' }
$edgeArgs = @(
  '--remote-debugging-port=9222',
  '--remote-allow-origins=*',
  '--no-first-run',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
  "--user-data-dir=$env:LOCALAPPDATA\Microsoft\Edge\User Data",
  '--profile-directory=Default',
  'https://i.chaoxing.com/base'
)
Start-Process -FilePath $edge -ArgumentList $edgeArgs
