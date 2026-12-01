# Gracefully close X2.EXE, kill leftover LcscAdKit backend processes.
$ErrorActionPreference = 'SilentlyContinue'
Get-Process X2 | Where-Object { $_.Threads.Count -gt 0 } | ForEach-Object { $_.CloseMainWindow() | Out-Null }
Start-Sleep -Seconds 3
Get-CimInstance Win32_Process | Where-Object { ($_.Name -like 'python*') -and ($_.CommandLine -match 'lcsc_ad_kit') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Get-Process iDesignADBackend | Stop-Process -Force
for ($i = 0; $i -lt 40; $i++) {
  $n = (Get-Process X2 | Where-Object { $_.Threads.Count -gt 0 }).Count
  if (-not $n) { break }
  Start-Sleep -Seconds 1
}
$n = (Get-Process X2 | Where-Object { $_.Threads.Count -gt 0 }).Count
Write-Output ("X2 remaining: " + $n)
