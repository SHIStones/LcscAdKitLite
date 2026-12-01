@echo off
chcp 936 >nul
cd /d "%~dp0"
echo =========================================================
echo    LcscAdKit - 解除应用程序控制策略拦截与文件锁定
echo =========================================================
echo.
echo 正在启动修复脚本（自动清除锁定并打开安全中心）...
powershell -ExecutionPolicy Bypass -NoProfile -File "%~dp0fix_policy.ps1"
