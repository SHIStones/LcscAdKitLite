"""
LcscAdKit 独立离线安装包构建脚本
自动收集编译产物、独立 Python 运行环境及 Web 前端，生成:
1. 单文件安装程序: dist/LcscAdKit-Setup.exe
2. 便携离线压缩包: dist/LcscAdKit-v0.1.0-Setup.zip
"""
import hashlib
import os
import shutil
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def get_file_hash(filepath, algo="sha256"):
    h = hashlib.new(algo)
    with open(filepath, "rb") as f:
        while chunk := f.read(8192 * 1024):
            h.update(chunk)
    return h.hexdigest()


def format_size(bytes_size):
    mb = bytes_size / (1024 * 1024)
    return f"{mb:.2f} MB"


def ignore_patterns(path, names):
    ignored = set()
    for name in names:
        if name in ("__pycache__", ".claude", ".git", ".pytest_cache", ".vs", "obj"):
            ignored.add(name)
        elif name.endswith((".pyc", ".pyo", ".pdb")):
            ignored.add(name)
    return ignored


def main():
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    workspace_root = os.path.abspath(os.path.join(root_dir, ".."))
    build_dir = os.path.join(root_dir, "build")
    deploy_dir = os.path.join(root_dir, "deploy")
    backend_dir = os.path.join(root_dir, "backend")
    web_dir = os.path.join(root_dir, "web")
    runtime_dir = os.path.join(root_dir, "runtime")

    dist_dir = os.path.join(workspace_root, "dist")
    staging_dir = os.path.join(dist_dir, "staging")

    seven_zip = os.environ.get("SEVEN_ZIP", r"C:\Program Files\7-Zip\7z.exe")
    seven_zip_sfx = os.environ.get("SEVEN_ZIP_SFX", r"C:\Program Files\7-Zip\7z.sfx")
    skip_build = ("--skip-build" in sys.argv[1:]) or (os.environ.get("SKIP_BUILD") == "1")

    if not os.path.isfile(seven_zip):
        print(f"[ERROR] 7-Zip not found at {seven_zip}")
        return 1

    print("===================================================")
    print("      LcscAdKit 独立离线安装包打包构建程序")
    print("===================================================")

    # 1. 确保最新构建（在 GitHub Actions 无 Altium SDK 环境可通过 --skip-build 跳过 DLL 编译）
    if skip_build:
        print("\n[1/5] 已启用 --skip-build，直接复用预构建产物...")
    else:
        build_cmd = os.path.join(root_dir, "build.cmd")
        print("\n[1/5] 执行 build.cmd 编译最新 C# 插件、启动器与安装器...")
        res = subprocess.run(["cmd", "/c", build_cmd], cwd=root_dir)
        if res.returncode != 0:
            print("[FAIL] 编译失败，终止打包。")
            return 1

    # 2. 准备 staging 目录
    print(f"\n[2/5] 准备 staging 目录: {staging_dir}")
    if os.path.exists(staging_dir):
        shutil.rmtree(staging_dir)
    os.makedirs(staging_dir, exist_ok=True)

    # 拷贝核心文件
    top_files = [
        (os.path.join(build_dir, "Installer.exe"), "Installer.exe"),
        (os.path.join(build_dir, "LcscAdPlugin.dll"), "LcscAdPlugin.dll"),
        (os.path.join(build_dir, "iDesignADBackend.exe"), "iDesignADBackend.exe"),
        (os.path.join(deploy_dir, "LcscAdKit.ins"), "LcscAdKit.ins"),
        (os.path.join(deploy_dir, "LcscAdKit.rcs"), "LcscAdKit.rcs"),
        (os.path.join(deploy_dir, "install.ps1"), "install.ps1"),
    ]

    for src, dst_name in top_files:
        if not os.path.isfile(src):
            print(f"[FAIL] 缺少必要文件: {src}")
            return 1
        dst = os.path.join(staging_dir, dst_name)
        shutil.copy2(src, dst)
        print(f"  + 文件: {dst_name}")

    # 写入一键安装批处理脚本 (原生调用 PowerShell 脚本，完全免受 Win11 智能应用控制 SAC 拦截)
    install_bat_path = os.path.join(staging_dir, "一键安装.bat")
    with open(install_bat_path, "w", encoding="gbk") as f:
        f.write(
            "@echo off\r\n"
            "chcp 936 >nul\r\n"
            "cd /d \"%~dp0\"\r\n"
            "echo ===================================================\r\n"
            "echo      LcscAdKit (立创元器件 AD 扩展) 自动化安装\r\n"
            "echo ===================================================\r\n"
            "echo.\r\n"
            "echo 正在启动自动化安装脚本（免拦截模式）...\r\n"
            "powershell -ExecutionPolicy Bypass -NoProfile -File \"%~dp0install.ps1\"\r\n"
        )
    print("  + 脚本: 一键安装.bat (免拦截脚本版)")

    # 写入带图形界面的安装向导启动脚本
    gui_bat_path = os.path.join(staging_dir, "一键安装(图形向导).bat")
    with open(gui_bat_path, "w", encoding="gbk") as f:
        f.write(
            "@echo off\r\n"
            "chcp 936 >nul\r\n"
            "cd /d \"%~dp0\"\r\n"
            "powershell -Command \"Start-Process '%~dp0Installer.exe' -Verb RunAs\"\r\n"
        )
    print("  + 脚本: 一键安装(图形向导).bat")

    # 写入一键卸载批处理脚本
    uninstall_bat_path = os.path.join(staging_dir, "一键卸载.bat")
    with open(uninstall_bat_path, "w", encoding="gbk") as f:
        f.write(
            "@echo off\r\n"
            "chcp 936 >nul\r\n"
            "cd /d \"%~dp0\"\r\n"
            "powershell -Command \"Start-Process '%~dp0Installer.exe' -Verb RunAs\"\r\n"
        )
    print("  + 脚本: 一键卸载.bat")

    # 写入解除策略阻止与锁定脚本
    fix_policy_bat = os.path.join(staging_dir, "一键解除策略阻止.bat")
    with open(fix_policy_bat, "w", encoding="gbk") as f:
        f.write(
            "@echo off\r\n"
            "chcp 936 >nul\r\n"
            "cd /d \"%~dp0\"\r\n"
            "echo =========================================================\r\n"
            "echo    LcscAdKit - 解除应用程序控制策略拦截与文件锁定\r\n"
            "echo =========================================================\r\n"
            "echo.\r\n"
            "echo 正在启动修复脚本（自动清除锁定并打开安全中心）...\r\n"
            "powershell -ExecutionPolicy Bypass -NoProfile -File \"%~dp0fix_policy.ps1\"\r\n"
        )
    print("  + 脚本: 一键解除策略阻止.bat")

    fix_policy_ps1_src = os.path.join(os.path.dirname(__file__), "fix_policy.ps1")
    if os.path.isfile(fix_policy_ps1_src):
        shutil.copy2(fix_policy_ps1_src, os.path.join(staging_dir, "fix_policy.ps1"))
        print("  + 脚本: fix_policy.ps1")

    # 写入使用说明文档
    readme_path = os.path.join(staging_dir, "使用说明与故障排除.txt")
    with open(readme_path, "w", encoding="utf-8") as f:
        f.write(
            "========================================================================\r\n"
            "        LcscAdKit (立创元器件 Altium Designer 扩展套件)\r\n"
            "========================================================================\r\n\r\n"
            "【功能概述】\r\n"
            "LcscAdKit 是专为 Altium Designer 打造的元器件检索与一键放置扩展套件。\r\n"
            "支持在 AD 中直接搜索立创商城、嘉立创 EDA 官方库，一键获取元器件符号(Schematic)、\r\n"
            "PCB封装(Footprint)、3D STEP模型及完整工程物料参数(LCSC/MPN/成本/数据手册等)，\r\n"
            "并支持自动绑定 3D 模型与库管理。\r\n\r\n"
            "【零依赖环境说明】\r\n"
            "1. 适用系统: Windows 10 / Windows 11 (64-bit)\r\n"
            "2. 适用版本: Altium Designer 18 / 19 / 20 / 21 / 22 / 23 / 24 等所有版本\r\n"
            "3. 目标电脑【无需】安装 Python、无需配置任何环境变量，已内置独立运行环境。\r\n\r\n"
            "------------------------------------------------------------------------\r\n"
            "【遇到“应用程序控制策略已阻止此文件”或无预览/放置报错的终极解决办法】\r\n"
            "------------------------------------------------------------------------\r\n"
            "错误表现：\r\n"
            "在 AD 面板中提示：\r\n"
            "“放置失败: DLL load failed while importing lcsc_client: 应用程序控制策略已阻止此文件”\r\n"
            "或“预览生成失败: ImportError: DLL load failed while importing easyeda_parser: 应用程序控制策略已阻止此文件”\r\n\r\n"
            "根本原因：\r\n"
            "Windows 11 的【智能应用控制 (Smart App Control, SAC)】是一项针对消费级用户的强制安全策略。\r\n"
            "开启该策略后，Windows 内核会拦截所有未购买商业数字签名的 Python 底层扩展库（.pyd / .dll）。\r\n\r\n"
            "解决方式（推荐两步法）：\r\n\r\n"
            "第一步（最彻底）：关闭系统的【智能应用控制】\r\n"
            "  1. 按 Win + R 键打开运行，输入: windowsdefender://appbrowser 按回车\r\n"
            "     （或打开 Windows【设置】->【隐私和安全性】->【Windows 安全中心】->【应用和浏览器控制】）\r\n"
            "  2. 点击【智能应用控制设置】\r\n"
            "  3. 将选项由【开启】或【评估】切换为【关闭】（这是工程与开发者电脑的标准推荐设置）\r\n\r\n"
            "第二步：清除文件的网络锁定\r\n"
            "  双击运行本目录下的【一键解除策略阻止.bat】（以管理员身份运行），\r\n"
            "  它会自动清除 Altium 扩展目录下所有从网络接收文件的锁定标记。\r\n\r\n"
            "完成上述操作后，重新打开 Altium Designer 即可畅快使用全部功能！\r\n\r\n"
            "------------------------------------------------------------------------\r\n"
            "【使用方式】\r\n"
            "安装完成后启动 Altium Designer，在界面右下角【Panels】菜单中勾选【LcscAdKit】即可开启！\r\n"
            "========================================================================\r\n"
        )
    print("  + 说明: 使用说明与故障排除.txt")

    # 拷贝子目录
    subdirs = [
        (os.path.join(deploy_dir, "Scripts"), "Scripts"),
        (backend_dir, "backend"),
        (web_dir, "web"),
        (runtime_dir, "runtime"),
    ]

    for src_dir, dst_name in subdirs:
        if not os.path.isdir(src_dir):
            print(f"[FAIL] 缺少必要目录: {src_dir}")
            return 1
        dst_dir = os.path.join(staging_dir, dst_name)
        print(f"  + 目录: {dst_name} ...")
        shutil.copytree(src_dir, dst_dir, ignore=ignore_patterns)

    # 3. 创建 ZIP 离线便携包
    mx_level = os.environ.get("SEVEN_ZIP_LEVEL", "9")
    zip_output = os.path.join(dist_dir, "LcscAdKit-v0.1.0-Setup.zip")
    if os.path.exists(zip_output):
        os.remove(zip_output)
    print(f"\n[3/5] 打包便携离线 ZIP 压缩包: {zip_output}")
    cmd_zip = [seven_zip, "a", "-tzip", f"-mx={mx_level}", "-mmt=on", zip_output, "*"]
    res = subprocess.run(cmd_zip, cwd=staging_dir, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        print("[FAIL] ZIP 打包失败:\n" + res.stderr.decode("utf-8", errors="ignore"))
        return 1
    print(f"  [OK] ZIP 包生成成功: {format_size(os.path.getsize(zip_output))}")

    # 4. 创建 7z SFX 自解压单文件安装程序
    print("\n[4/5] 构建单文件自解压安装程序: LcscAdKit-Setup.exe")
    temp_7z = os.path.join(dist_dir, "payload.7z")
    if os.path.exists(temp_7z):
        os.remove(temp_7z)

    cmd_7z = [seven_zip, "a", "-t7z", f"-mx={mx_level}", "-mmt=on", "-ms=on", temp_7z, "*"]
    res = subprocess.run(cmd_7z, cwd=staging_dir, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        print("[FAIL] 7z 压缩失败:\n" + res.stderr.decode("utf-8", errors="ignore"))
        return 1

    sfx_config_path = os.path.join(dist_dir, "sfx_config.txt")
    with open(sfx_config_path, "w", encoding="utf-8") as f:
        f.write(
            ";!@Install@!UTF-8!\r\n"
            "Title=\"LcscAdKit 安装向导\"\r\n"
            "BeginPrompt=\"即将启动 LcscAdKit (立创元器件 AD 扩展) 安装向导，是否继续？\"\r\n"
            "RunProgram=\"Installer.exe\"\r\n"
            ";!@InstallEnd@!\r\n"
        )

    sfx_exe_output = os.path.join(dist_dir, "LcscAdKit-Setup.exe")
    if os.path.exists(sfx_exe_output):
        os.remove(sfx_exe_output)

    # 拼接: 7z.sfx + sfx_config.txt + payload.7z -> LcscAdKit-Setup.exe
    with open(sfx_exe_output, "wb") as out_f:
        with open(seven_zip_sfx, "rb") as sfx_f:
            shutil.copyfileobj(sfx_f, out_f)
        with open(sfx_config_path, "rb") as cfg_f:
            shutil.copyfileobj(cfg_f, out_f)
        with open(temp_7z, "rb") as payload_f:
            shutil.copyfileobj(payload_f, out_f)

    # 清理临时文件
    os.remove(temp_7z)
    os.remove(sfx_config_path)

    print(f"  [OK] 单文件安装包生成成功: {format_size(os.path.getsize(sfx_exe_output))}")

    # 5. 校验与信息统计
    print("\n[5/5] 安装包生成汇总:")
    for path in [sfx_exe_output, zip_output]:
        size_str = format_size(os.path.getsize(path))
        sha256 = get_file_hash(path)
        print(f"  文件: {os.path.basename(path)}")
        print(f"  路径: {path}")
        print(f"  大小: {size_str}")
        print(f"  SHA256: {sha256}")
        print()

    print("构建全部顺利完成！任何全新电脑解压或运行该安装包均可直接使用。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
