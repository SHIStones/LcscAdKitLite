# LcscAdKit 纯脚本绿色安装程序 (免受 Windows 11 智能应用控制 SAC 拦截)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# 1. 自动请求管理员权限 (Elevate to Administrator)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "正在请求管理员权限以写入系统与扩展配置..." -ForegroundColor Yellow
    Start-Process powershell -ArgumentList "-ExecutionPolicy Bypass -NoProfile -File `"$PSCommandPath`"" -Verb RunAs
    exit
}

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "   LcscAdKit (立创元器件 AD 扩展) 自动化安装脚本" -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan
Write-Host ""

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

# 判断当前运行环境是源码目录还是安装包根目录
$packageRoot = $scriptDir
if (-not (Test-Path (Join-Path $packageRoot "backend")) -and (Test-Path (Join-Path $scriptDir "..\backend"))) {
    $packageRoot = Resolve-Path (Join-Path $scriptDir "..")
}

# 2. 解除当前目录下所有文件的安全锁定 (Unblock)
Write-Host "[1/5] 正在解除文件的网络下载安全锁定 (Unblock)..." -ForegroundColor Yellow
try {
    Get-ChildItem -Path $packageRoot -Recurse -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
} catch {}

# 3. 检查 Altium Designer 运行状态
Write-Host "[2/5] 检查 Altium Designer 运行状态..." -ForegroundColor Yellow
$x2 = Get-Process -Name "X2" -ErrorAction SilentlyContinue
if ($x2) {
    Write-Host "  检测到 Altium Designer (X2.EXE) 正在运行，正在尝试平稳关闭..." -ForegroundColor Yellow
    try {
        $x2 | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    } catch {
        Write-Host "  [提示] 无法自动关闭 Altium Designer，请手动关闭 AD 软件后再继续。" -ForegroundColor Magenta
    }
}

# 4. 自动探测 Altium Designer 安装目标
Write-Host "[3/5] 正在扫描已安装的 Altium Designer 版本..." -ForegroundColor Yellow
$programData = [System.Environment]::GetFolderPath([System.Environment+SpecialFolder]::CommonApplicationData)
$altiumRoot = Join-Path $programData "Altium"

if (-not (Test-Path $altiumRoot)) {
    Write-Host "[错误] 未在 $programData 下找到 Altium 目录，请检查是否已安装 Altium Designer！" -ForegroundColor Red
    Read-Host "按回车键退出..."
    exit 1
}

$targets = @()
Get-ChildItem -Path $altiumRoot -Directory | Where-Object { $_.Name -notlike "*_Security" } | ForEach-Object {
    $extDir = Join-Path $_.FullName "Extensions"
    $regFile = Join-Path $extDir "ExtensionsRegistry.xml"
    if (Test-Path $regFile) {
        $targets += [PSCustomObject]@{
            Name = $_.Name
            Dir = $_.FullName
            ExtDir = $extDir
            RegFile = $regFile
        }
    }
}

if ($targets.Count -eq 0) {
    Write-Host "[错误] 未检测到包含 ExtensionsRegistry.xml 的有效 Altium Designer 实例！" -ForegroundColor Red
    Read-Host "按回车键退出..."
    exit 1
}

Write-Host "  已检测到 $($targets.Count) 个 Altium Designer 目标:" -ForegroundColor Green
foreach ($t in $targets) {
    Write-Host "  - $($t.Name)" -ForegroundColor Green
}

# 5. 部署文件并注册
foreach ($target in $targets) {
    Write-Host "`n[4/5] 正在为 [$($target.Name)] 部署扩展..." -ForegroundColor Cyan
    $targetKitDir = Join-Path $target.ExtDir "LcscAdKit"
    if (-not (Test-Path $targetKitDir)) {
        New-Item -ItemType Directory -Path $targetKitDir -Force | Out-Null
    }

    # 顶层文件
    $topFiles = @("LcscAdPlugin.dll", "iDesignADBackend.exe", "LcscAdKit.ins", "LcscAdKit.rcs")
    foreach ($f in $topFiles) {
        $src = Join-Path $packageRoot $f
        if (-not (Test-Path $src)) {
            $src = Join-Path (Join-Path $packageRoot "build") $f
        }
        if (-not (Test-Path $src)) {
            $src = Join-Path (Join-Path $packageRoot "deploy") $f
        }
        if (Test-Path $src) {
            Copy-Item -Path $src -Destination (Join-Path $targetKitDir $f) -Force
            Write-Host "  + 复制文件: $f"
        }
    }

    # 目录
    $subDirs = @("Scripts", "backend", "web", "runtime")
    foreach ($d in $subDirs) {
        $srcDir = Join-Path $packageRoot $d
        if (-not (Test-Path $srcDir) -and (Test-Path (Join-Path (Join-Path $packageRoot "deploy") $d))) {
            $srcDir = Join-Path (Join-Path $packageRoot "deploy") $d
        }
        if (Test-Path $srcDir) {
            $destDir = Join-Path $targetKitDir $d
            Write-Host "  + 正在部署: $d (包含独立运行环境及资源)..."
            if (Test-Path $destDir) {
                Remove-Item -Path $destDir -Recurse -Force -ErrorAction SilentlyContinue
            }
            Copy-Item -Path $srcDir -Destination $targetKitDir -Recurse -Force
        }
    }

    # 解除目标目录下的所有锁定
    Get-ChildItem -Path $targetKitDir -Recurse -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue

    # 注册到 ExtensionsRegistry.xml
    Write-Host "[5/5] 正在写入 Altium 扩展注册表..." -ForegroundColor Cyan
    $regPath = $target.RegFile
    $xmlContent = [System.IO.File]::ReadAllText($regPath, [System.Text.Encoding]::UTF8)

    # 备份
    $backupDir = Join-Path $env:LOCALAPPDATA "LcscAdKit\registry-backups"
    if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }
    $backupFile = Join-Path $backupDir "RegistryBackup-$(Get-Date -Format 'yyyyMMdd-HHmmss').xml"
    [System.IO.File]::WriteAllText($backupFile, $xmlContent, [System.Text.Encoding]::UTF8)
    Write-Host "  已备份原注册表至: $backupFile"

    $now = [DateTime]::Now
    $epoch = New-Object DateTime 1899, 12, 30
    $oleDate = ($now - $epoch).TotalSeconds / 86400.0
    $itemGuid = [Guid]::NewGuid().ToString("B").ToUpper()
    $verGuid = [Guid]::NewGuid().ToString("B").ToUpper()
    $oleStr = $oleDate.ToString("F8")

    $itemXml = @"
  <Item HRID="LcscAdKit" Guid="$itemGuid">
    <Path>$targetKitDir</Path>
    <Status>0</Status>
    <VaultGuid></VaultGuid>
    <CreatedBy>LcscAdKit</CreatedBy>
    <CategoryGuid>B961F669-1755-4BD0-8C77-53C8BDA2AA50</CategoryGuid>
    <CategoryName></CategoryName>
    <ReadMe></ReadMe>
    <Help></Help>
    <Requirements></Requirements>
    <Title>LcscAdKit</Title>
    <ShortDescription>LCSC component catalog for Altium Designer</ShortDescription>
    <LongDescription></LongDescription>
    <SmallImage></SmallImage>
    <LargeImage></LargeImage>
    <Version>0.1.0.0</Version>
    <VersionGuid>$verGuid</VersionGuid>
    <ReleasedDate>0</ReleasedDate>
    <ReleaseNotes>Original interoperability scaffold</ReleaseNotes>
    <DateInstalled>$oleStr</DateInstalled>
    <PlatformVersions>
      <DXP BuildNumber="0.0.0.0"/>
      <EDP BuildNumber="0.0.0.0"/>
      <MaxDXP BuildNumber="0.0.0.0"/>
      <MaxEDP BuildNumber="0.0.0.0"/>
    </PlatformVersions>
  </Item>
"@

    if ($xmlContent -match 'HRID="LcscAdKit"') {
        $xmlContent = [System.Text.RegularExpressions.Regex]::Replace($xmlContent, '  <Item HRID="LcscAdKit".*?</Item>\r?\n', "$itemXml`r`n", [System.Text.RegularExpressions.RegexOptions]::Singleline)
        Write-Host "  更新已有 LcscAdKit 登记项" -ForegroundColor Green
    } else {
        $pos = $xmlContent.LastIndexOf("</Extensions>")
        if ($pos -lt 0) {
            $pos = $xmlContent.LastIndexOf("</ExtensionsRegistry>")
        }
        if ($pos -ge 0) {
            $xmlContent = $xmlContent.Substring(0, $pos) + $itemXml + "`r`n" + $xmlContent.Substring($pos)
            Write-Host "  插入全新 LcscAdKit 登记项" -ForegroundColor Green
        } else {
            $xmlContent = "<?xml version=""1.0"" encoding=""UTF-8""?>`r`n<Extensions>`r`n" + $itemXml + "`r`n</Extensions>`r`n"
            Write-Host "  创建全新 Extensions 根节点并写入登记项" -ForegroundColor Green
        }
    }
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($regPath, $xmlContent, $utf8NoBom)
}

# 6. 初始化配置
$localDir = Join-Path $env:LOCALAPPDATA "LcscAdKit"
if (-not (Test-Path $localDir)) { New-Item -ItemType Directory -Path $localDir -Force | Out-Null }
$settingsPath = Join-Path $localDir "settings.json"
if (-not (Test-Path $settingsPath)) {
    Set-Content -Path $settingsPath -Value "{\n  `"auto_open_plugin`": true\n}\n" -Encoding UTF8
}

Write-Host ""
Write-Host "===================================================" -ForegroundColor Green
Write-Host "          LcscAdKit 安装成功！" -ForegroundColor Green
Write-Host "===================================================" -ForegroundColor Green
Write-Host "请启动或重启 Altium Designer，在界面右下角【Panels】菜单中勾选【LcscAdKit】即可开启侧边栏！`n" -ForegroundColor White
Read-Host "安装完成，按回车键退出..."
