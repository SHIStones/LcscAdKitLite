"""开发预览启动器:独立后端实例(端口 8766),供浏览器预览用。"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from lcsc_ad_kit.__main__ import main

TMP = os.path.join(os.environ.get("TEMP", "."), "lcsc-web-test")
os.makedirs(TMP, exist_ok=True)

sys.exit(main([
    "--session-file", os.path.join(TMP, "session-dev.json"),
    "--altium-root", "",
    "--version", "0.1.0",
    "--data-dir", os.path.join(TMP, "data-dev"),
    "--launch-token", "dev-token",
    "--host-pid", "0",
    "--port", "8766",
    "--web-root", os.path.join(HERE, "..", "web"),
]))
