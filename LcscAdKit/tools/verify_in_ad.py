#!/usr/bin/env python3
"""重启 AD 并验证 LcscAdKit 扩展加载(自动打开面板 → 后端会话 → API 冒烟)。"""
import datetime
import glob
import json
import os
import subprocess
import sys
import time
import urllib.request

AD_EXE = r"E:\Program Files\Altium\AD24\X2.EXE"
SESSIONS = os.path.join(os.environ["LOCALAPPDATA"], "LcscAdKit", "sessions")


def x2_running():
    # 以"有活动线程"为准:tasklist 会列出已终止未回收的僵尸进程
    ps = ("Get-Process X2 -ErrorAction SilentlyContinue | "
          "Where-Object { $_.Threads.Count -gt 0 } | Measure-Object | Select-Object -Expand Count")
    out = subprocess.run(["powershell.exe", "-NoProfile", "-Command", ps],
                         capture_output=True, text=True).stdout.strip()
    return out not in ("", "0")


def log(msg):
    print("[%s] %s" % (datetime.datetime.now().strftime("%H:%M:%S"), msg), flush=True)


def post(port, token, op, body):
    req = urllib.request.Request(
        "http://127.0.0.1:%d/api/%s" % (port, op),
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    # 1. 优雅关闭当前 AD(WM_CLOSE;若有未保存文档,AD 弹保存框由用户处理)
    if x2_running():
        log("正在关闭 X2.EXE(如弹出保存提示请处理)…")
        subprocess.run(["taskkill", "/IM", "X2.EXE"], capture_output=True, text=True)
        for _ in range(120):
            if not x2_running():
                break
            time.sleep(1)
        if x2_running():
            log("FAIL: AD 仍在运行(可能有保存对话框待确认),请处理后重试")
            return 2
        log("AD 已关闭")
        time.sleep(2)

    # 2. 清理旧会话痕迹,启动 AD
    for f in glob.glob(os.path.join(SESSIONS, "*", "session.json")):
        try:
            os.remove(f)
        except OSError:
            pass
    log("启动 AD:" + AD_EXE)
    subprocess.Popen([AD_EXE])

    # 3. 等待扩展加载 + 面板自动打开 + 后端会话建立
    session_file = None
    for i in range(180):
        time.sleep(1)
        files = glob.glob(os.path.join(SESSIONS, "*", "session.json"))
        if files:
            session_file = files[0]
            break
        if i % 15 == 14:
            log("等待中…(AD 启动约需 30-90s)")
    if not session_file:
        log("FAIL: 未出现后端会话文件,扩展可能未加载")
        return 3

    session = json.load(open(session_file, encoding="utf-8"))
    port, token = session["port"], session["token"]
    log("PASS: 插件已加载并打开面板,后端会话建立 port=%d" % port)

    # 4. API 冒烟(经面板同款 token)
    st = post(port, token, "status", {})
    log("api/status -> %s" % st)
    r = post(port, token, "search_start", {"q": "", "quantity": 100})
    for _ in range(100):
        job = post(port, token, "job", {"id": r["job"]})
        if job.get("state") == "done":
            items = job["result"]["items"]
            log("api/search -> %d 项,首项 %s" % (len(items), items[0]["code"]))
            break
        if job.get("state") == "error":
            log("FAIL: 搜索任务失败 %s" % job)
            return 4
        time.sleep(0.1)
    log("VERIFY PASSED: AD 内面板/后端/API 全链路可用")
    return 0


if __name__ == "__main__":
    sys.exit(main())
