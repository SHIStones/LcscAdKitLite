#!/usr/bin/env python3
"""后端冒烟测试:启动服务并走通 搜索→详情→生成→凭证→放置→回执 全链路。"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND = os.path.join(ROOT, "backend")


def post(port, token, op, body):
    req = urllib.request.Request(
        "http://127.0.0.1:%d/api/%s" % (port, op),
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def host_post(port, host_token, op, body):
    req = urllib.request.Request(
        "http://127.0.0.1:%d/host/%s" % (port, op),
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": "Bearer " + host_token, "Content-Type": "application/json"},
        method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def wait_job(port, token, job_id):
    for _ in range(100):
        job = post(port, token, "job", {"id": job_id})
        if job.get("state") == "done":
            return job["result"]
        if job.get("state") == "error":
            raise SystemExit("job failed: " + str(job))
        time.sleep(0.1)
    raise SystemExit("job timeout")


def main():
    data_dir = tempfile.mkdtemp(prefix="lcsc-ad-kit-")
    session_file = os.path.join(data_dir, "session.json")
    env = dict(os.environ, PYTHONPATH=BACKEND)
    proc = subprocess.Popen(
        [sys.executable, "-m", "lcsc_ad_kit",
         "--session-file", session_file, "--altium-root", "",
         "--version", "0.1.0-test", "--data-dir", data_dir,
         "--launch-token", "test-launch-token", "--host-pid", str(os.getpid()),
         "--port", "0"],
        env=env)
    try:
        for _ in range(100):
            if os.path.exists(session_file):
                break
            time.sleep(0.1)
        session = json.load(open(session_file, encoding="utf-8"))
        port, token, host_token = session["port"], session["token"], session["host_token"]
        print("session:", {k: v for k, v in session.items() if k != "token" and k != "host_token"})

        r = post(port, token, "search_start", {"q": "0603", "quantity": 100})
        items = wait_job(port, token, r["job"])["items"]
        assert items, "search returned no items"
        print("search ok:", len(items), "items, first =", items[0]["code"])

        detail = post(port, token, "detail", {"code": items[0]["code"]})
        assert "symbol" in detail
        print("detail ok:", detail["code"], detail["mpn"])

        r = post(port, token, "prepare", {"code": detail["code"], "symbol_width_steps": 1})
        plan = wait_job(port, token, r["job"])
        print("prepare ok:", plan["status"], plan["schlib"])
        assert os.path.exists(plan["files"][0]["path"]), "symbol snapshot missing"

        r = post(port, token, "ticket", {"id": r["job"]})
        ticket = r["ticket"]
        assert len(ticket) == 32 and tickets_ok(ticket)
        print("ticket ok:", ticket[:8] + "...")

        r = post(port, token, "host_place", {"ticket": ticket})
        action_id = r["id"]
        assert r["state"] == "queued"
        print("host_place ok: queued", action_id)

        action = host_post(port, host_token, "host_poll", {})
        assert action.get("id") == action_id, "plugin should receive the action"
        print("host_poll ok:", action["kind"], action["part"])

        host_post(port, host_token, "host_ack",
                  {"id": action_id, "ok": True, "state": "done", "message": "OK"})
        status = post(port, token, "placement_status", {"id": action_id})
        assert status["state"] == "done"
        print("placement_status ok:", status["state"])

        st = post(port, token, "status", {})
        print("status ok:", st)
        print("\nSMOKE TEST PASSED")
    finally:
        proc.terminate()
        proc.wait(timeout=10)


def tickets_ok(t):
    import re
    return re.match(r"^[0-9a-f]{32}$", t) is not None


if __name__ == "__main__":
    main()
