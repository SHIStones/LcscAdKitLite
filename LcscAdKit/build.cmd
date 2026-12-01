@echo off
rem LcscAdKit plugin build (csc, .NET Framework 4.8)
rem usage: build.cmd [AltiumRoot]   default: E:\Program Files\Altium\AD24
setlocal
set ADROOT=%~1
if "%ADROOT%"=="" set ADROOT=E:\Program Files\Altium\AD24
set CSC=C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe
set OUT=%~dp0build
if not exist "%OUT%" mkdir "%OUT%"

"%CSC%" /nologo /target:library /platform:anycpu ^
  /out:"%OUT%\LcscAdPlugin.dll" ^
  /r:"%ADROOT%\System\Altium.SDK.dll" ^
  /r:"%ADROOT%\System\Altium.SDK.Interfaces.dll" ^
  /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll ^
  /r:System.Net.Http.dll /r:System.Runtime.Serialization.dll /r:System.Xml.dll ^
  "%~dp0src\LcscAdPlugin\*.cs"

if errorlevel 1 (
  echo [FAIL] compile failed
  exit /b 1
)
echo [OK] %OUT%\LcscAdPlugin.dll

"%CSC%" /nologo /target:winexe /platform:anycpu ^
  /out:"%OUT%\iDesignADBackend.exe" ^
  "%~dp0src\BackendLauncher\*.cs"

if errorlevel 1 (
  echo [FAIL] backend launcher compile failed
  exit /b 1
)
echo [OK] %OUT%\iDesignADBackend.exe

"%CSC%" /nologo /target:winexe /platform:anycpu ^
  /win32manifest:"%~dp0src\Installer\app.manifest" ^
  /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll ^
  /out:"%OUT%\Installer.exe" ^
  "%~dp0src\Installer\*.cs"

if errorlevel 1 (
  echo [FAIL] installer compile failed
  exit /b 1
)
echo [OK] %OUT%\Installer.exe
endlocal
