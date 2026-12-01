#!/usr/bin/env python3
"""LcscAdKit 插件编译脚本(跨 shell,无参数转义问题)。

用法:
    python tools/build_plugin.py [Altium安装目录]

环境变量:
    CSC    csc.exe 路径(默认 C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe)
    AD24   Altium 安装目录(默认 E:\\Program Files\\Altium\\AD24)
"""
import glob
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSC = os.environ.get("CSC", r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe")
AD = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AD24", r"E:\Program Files\Altium\AD24")
OUT_DIR = os.path.join(ROOT, "build")
OUT = os.path.join(OUT_DIR, "LcscAdPlugin.dll")

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    sources = sorted(glob.glob(os.path.join(ROOT, "src", "LcscAdPlugin", "*.cs")))
    refs = [
        os.path.join(AD, "System", "Altium.SDK.dll"),
        os.path.join(AD, "System", "Altium.SDK.Interfaces.dll"),
        "System.dll", "System.Core.dll", "System.Windows.Forms.dll",
        "System.Drawing.dll", "System.Net.Http.dll", "System.Runtime.Serialization.dll",
        "System.Xml.dll",
    ]
    missing = [r for r in refs if r.endswith(".dll") and os.path.isabs(r) and not os.path.exists(r)]
    if missing:
        sys.exit("缺少 SDK 引用: " + ", ".join(missing) + "\n请传入正确的 Altium 安装目录。")
    cmd = [CSC, "/nologo", "/target:library", "/platform:anycpu", "/out:" + OUT]
    cmd += ["/r:" + r for r in refs]
    cmd += sources
    print(" ".join('"%s"' % c if " " in c else c for c in cmd))
    proc = subprocess.run(cmd, capture_output=True)
    sys.stdout.write(proc.stdout.decode("gbk", errors="replace"))
    sys.stderr.write(proc.stderr.decode("gbk", errors="replace"))
    if proc.returncode != 0:
        sys.exit("[FAIL] 编译失败")
    print("[OK] " + OUT)

if __name__ == "__main__":
    main()
