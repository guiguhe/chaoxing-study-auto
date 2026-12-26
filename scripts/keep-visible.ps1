# Keep the automation Edge window "restored" (not minimized) and off-screen,
# so document.visibilityState stays 'visible' (Chaoxing pauses video when hidden).
$src = @"
using System;
using System.Runtime.InteropServices;
public class WKeep {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
}
"@
Add-Type -TypeDefinition $src
while ($true) {
  try {
    $p = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -match 'remote-debugging-port=9222' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    if ($p) {
      $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
      if ($gp) {
        $gp.Refresh()
        $h = $gp.MainWindowHandle
        if ($h -ne 0) {
          $needMove = $false
          if ([WKeep]::IsIconic($h)) {
            [WKeep]::ShowWindow($h, 9) | Out-Null
            Start-Sleep -Milliseconds 300
            $needMove = $true
          }
          $r = New-Object WKeep+RECT
          if ([WKeep]::GetWindowRect($h, [ref]$r)) { if ($r.L -gt -3000) { $needMove = $true } }
          if ($needMove) { [WKeep]::SetWindowPos($h, [IntPtr]::Zero, -4000, -4000, 0, 0, 0x0001 -bor 0x0004) | Out-Null }
        }
      }
    }
  } catch { }
  Start-Sleep -Seconds 8
}
