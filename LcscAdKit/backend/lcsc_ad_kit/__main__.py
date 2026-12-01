"""后端启动入口(与插件 HostSession 的命令行契约一致)。

    python -m lcsc_ad_kit --session-file <file> --altium-root <root> \
        --version <ver> --data-dir <dir> --launch-token <tok> --host-pid <pid>
"""
import argparse
import json
import os
import signal
import sys
import threading

from .server import AppState, serve


def main(argv=None):
    ap = argparse.ArgumentParser(prog="lcsc-ad-kit")
    ap.add_argument("--session-file", required=True)
    ap.add_argument("--altium-root", default="")
    ap.add_argument("--version", default="0.1.0")
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--launch-token", required=True)
    ap.add_argument("--host-pid", type=int, required=True)
    ap.add_argument("--port", type=int, default=0, help="固定端口(默认自动分配)")
    ap.add_argument("--web-root", default="", help="web 静态目录(默认 backend 同级 web/)")
    args = ap.parse_args(argv)

    data_dir = os.path.abspath(args.data_dir)
    os.makedirs(data_dir, exist_ok=True)

    try:
        from lcsc_ecad_tools.exporters import _ensure_ocp
        _ensure_ocp()
    except Exception as ocp_init_err:
        print(f"[WARN] OCP init error: {ocp_init_err}")

    existing_session = None
    if os.path.exists(args.session_file):
        try:
            with open(args.session_file, "r", encoding="utf-8") as f:
                existing_session = json.load(f)
        except Exception:
            pass

    state = AppState(data_dir, args.version)
    state.launch_token = args.launch_token
    state.session_file = os.path.abspath(args.session_file)
    if existing_session and existing_session.get("token"):
        state.token = existing_session["token"]
    if existing_session and existing_session.get("host_token"):
        state.host_token = existing_session["host_token"]
    if args.web_root:
        state.web_root = os.path.abspath(args.web_root)
    else:
        default_web = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
        state.web_root = default_web if os.path.isdir(default_web) else None

    listen_port = args.port or (existing_session.get("port", 0) if existing_session else 0)
    httpd = serve(listen_port, state)
    port = httpd.server_address[1]

    session = {
        "port": port,
        "token": state.token,
        "host_token": state.host_token,
        "pid": args.host_pid,
        "launch_token": args.launch_token,
    }
    tmp = args.session_file + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(session, f, ensure_ascii=False)
    os.replace(tmp, args.session_file)

    print("lcsc-ad-kit backend listening on 127.0.0.1:%d (data=%s)" % (port, data_dir))

    stop = threading.Event()

    def _on_term(*_):
        stop.set()

    signal.signal(signal.SIGTERM, _on_term)
    try:
        stop.wait()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.shutdown()
        try:
            os.remove(args.session_file)
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
