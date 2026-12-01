# Generic IE11 screenshot: ie_shot2.ps1 <url-path> <out-png> [height]
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[N.W]::SetProcessDPIAware() | Out-Null
$reg = 'HKCU:\Software\Microsoft\Internet Explorer\Main\FeatureControl\FEATURE_BROWSER_EMULATION'
New-Item -Path $reg -Force | Out-Null
Set-ItemProperty -Path $reg -Name 'powershell.exe' -Value 11001 -Type DWord

$token = (Get-Content "$env:TEMP\lcsc-web-test\session-dev.json" | ConvertFrom-Json).token
$path = "index.html"
if ($args.Length -gt 0) { $path = $args[0] }
$out = "$env:TEMP\lcsc-web-test\ie_shot.png"
if ($args.Length -gt 1) { $out = $args[1] }
$h = 900
if ($args.Length -gt 2) { $h = [int]$args[2] }
$sh = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Height
if ($h -gt ($sh - 8)) { $h = $sh - 8 }
$w = 557
if ($args.Length -gt 3) { $w = [int]$args[3] }

$url = "http://127.0.0.1:8766/" + $path + "#$token"
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point(20, 0)
$form.ClientSize = New-Object System.Drawing.Size($w, $h)
$form.TopMost = $true
$wb = New-Object System.Windows.Forms.WebBrowser
$wb.Dock = 'Fill'
$form.Controls.Add($wb)
$wb.Navigate($url)
$form.Show()
$t0 = [DateTime]::Now
while (([DateTime]::Now - $t0).TotalSeconds -lt 12) {
  [System.Windows.Forms.Application]::DoEvents()
  Start-Sleep -Milliseconds 100
}
Start-Sleep -Seconds 1
[System.Windows.Forms.Application]::DoEvents()
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$origin = $form.PointToScreen((New-Object System.Drawing.Point(0, 0)))
$g.CopyFromScreen($origin, (New-Object System.Drawing.Point(0, 0)), (New-Object System.Drawing.Size($w, $h)))
$g.Dispose()
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$form.Close()
Write-Output ("SAVED " + $out)
