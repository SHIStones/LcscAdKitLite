# LcscAdKit 解决“应用程序控制策略已阻止此文件”修复脚本
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "正在请求管理员权限以解除安全策略锁定..." -ForegroundColor Yellow
    Start-Process powershell -ArgumentList "-ExecutionPolicy Bypass -NoProfile -File `"$PSCommandPath`"" -Verb RunAs
    exit
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   LcscAdKit - 解除应用程序控制策略拦截与文件锁定工具" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

# 1. 递归解除 Altium 目录与当前目录的所有 Mark-of-the-Web 锁定
Write-Host "[1/3] 正在递归清除文件安全锁定 (Zone.Identifier)..." -ForegroundColor Yellow
$programData = [System.Environment]::GetFolderPath([System.Environment+SpecialFolder]::CommonApplicationData)
$altiumExt = Join-Path $programData "Altium"
if (Test-Path $altiumExt) {
    try {
        Get-ChildItem -Path $altiumExt -Recurse -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
        Write-Host "  + 已成功清除 Altium 扩展目录中的网络下载锁定！" -ForegroundColor Green
    } catch {
        Write-Host "  - 清除 Altium 目录锁定异常: $_" -ForegroundColor Red
    }
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
try {
    Get-ChildItem -Path $scriptDir -Recurse -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
    Write-Host "  + 已成功清除当前安装包目录中的网络下载锁定！" -ForegroundColor Green
} catch {}

# 2. 检查 Windows 11 智能应用控制 (Smart App Control) 状态
Write-Host "`n[2/3] 正在检测 Windows 11 智能应用控制 (Smart App Control) 状态..." -ForegroundColor Yellow
$sacState = 0
$sacKey = "HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy"
if (Test-Path $sacKey) {
    $val = (Get-ItemProperty -Path $sacKey -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState
    if ($null -ne $val) {
        $sacState = [int]$val
    }
}

if ($sacState -eq 1) {
    Write-Host "  [!] 检测到系统的【智能应用控制 (Smart App Control)】处于【开启】状态！" -ForegroundColor Red
    Write-Host "      这会导致系统内核策略强行拦截未购买微软公网商业证书的 Python 底层库（.pyd），" -ForegroundColor Yellow
    Write-Host "      从而引发报错: 应用程序控制策略已阻止此文件。" -ForegroundColor Yellow
    Write-Host "`n      解决办法: 必须在 Windows 安全中心将【智能应用控制】切换为【关闭】。" -ForegroundColor Cyan
} elseif ($sacState -eq 2) {
    Write-Host "  [i] 系统的【智能应用控制】处于【评估】状态。" -ForegroundColor Yellow
    Write-Host "      清除 Zone.Identifier 锁定后通常即可恢复正常。如果依然拦截，建议将其切换为【关闭】。" -ForegroundColor Yellow
} else {
    Write-Host "  [OK] 系统的【智能应用控制】处于【关闭】状态。" -ForegroundColor Green
}

# 3. 提供一键打开智能应用控制设置面板
Write-Host "`n[3/3] 操作指引:" -ForegroundColor Yellow
Write-Host "  如果您的 AD 依然报【应用程序控制策略已阻止此文件】：请关闭【智能应用控制】。" -ForegroundColor White
Write-Host "  正在为您打开 Windows 安全中心的【应用和浏览器控制】设置界面..." -ForegroundColor Cyan

try {
    Start-Process "windowsdefender://appbrowser"
} catch {
    try {
        Start-Process "ms-settings:windowsdefender"
    } catch {}
}

Write-Host "`n  请在弹出的设置窗口中:" -ForegroundColor Green
Write-Host "  1. 点击【智能应用控制设置】" -ForegroundColor Green
Write-Host "  2. 将选项由【开启】或【评估】改为【关闭】" -ForegroundColor Green
Write-Host "  3. 关闭并重新打开 Altium Designer 即可畅快使用！`n" -ForegroundColor Green

Read-Host "修复流程执行完毕，按回车键退出..."
