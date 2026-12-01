"""HTTP 服务:/api/*(前端)+ /host/*(插件)。

协议要点(与插件 LcscAdPlugin 对应):
- /api/*  Authorization: Bearer <token>       (token 在面板 URL hash)
- /host/* Authorization: Bearer <host_token>  (插件能力令牌)
- 异步任务:启动返回 job → 轮询 /api/job → 结果/凭证(ticket)
- 放置链:/api/ticket → /api/host_place → 插件 /host/host_poll 取任务
          → 执行 → /host/host_ack → /api/placement_status 轮询
"""
import json
import secrets
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import jobs, tickets, placement, catalog, licensing, settings as settings_mod
from .licensing import NullAccountProvider


class AppState:
    """进程内共享状态。"""

    def __init__(self, data_dir, version):
        self.data_dir = data_dir
        self.version = version
        self.token = secrets.token_urlsafe(24)          # 前端 Bearer
        self.host_token = secrets.token_urlsafe(24)     # 插件 Bearer
        self.launch_token = None                        # 启动契约校验
        self.jobs = jobs.JobRegistry()
        self.tickets = tickets.TicketRegistry()
        self.actions = placement.ActionQueue()          # 插件任务队列
        self.catalog = catalog.Catalog(data_dir)
        self.settings = settings_mod.Settings(data_dir, version=version)
        self.account = NullAccountProvider()            # 账号接入点(默认未接入)
        self.theme = "dark"
        self.lock = threading.Lock()

        # 初始化 DownloadedLibraries
        self.downloaded_libraries = None
        try:
            import idesign_ad.settings as id_settings
            import idesign_ad.downloaded_libraries as id_dl
            st_settings = id_settings.Settings(data_dir)
            self.downloaded_libraries = id_dl.DownloadedLibraries(st_settings)
            self._scan_and_populate_libraries()
        except Exception:
            pass

    def _scan_and_populate_libraries(self):
        import os
        if not self.downloaded_libraries:
            return
        # 扫描 generated 目录下的库文件
        gen_dir = os.path.join(self.data_dir, "generated")
        if os.path.isdir(gen_dir):
            for root, dirs, files in os.walk(gen_dir):
                for f in files:
                    if f.endswith(".SchLib") or f.endswith(".PcbLib"):
                        try:
                            self.downloaded_libraries.add(os.path.join(root, f))
                        except Exception:
                            pass
        # 扫描配置的符号与封装目录
        try:
            prof = self.settings.profile()
            sym_dir = prof.get("symbol_dir")
            fp_dir = prof.get("footprint_dir")
            known_stems = set()
            if sym_dir and os.path.isdir(sym_dir):
                for f in os.listdir(sym_dir):
                    if f.endswith(".SchLib"):
                        known_stems.add(os.path.splitext(f)[0].lower())
                        try:
                            self.downloaded_libraries.add(os.path.join(sym_dir, f))
                        except Exception:
                            pass
            if fp_dir and os.path.isdir(fp_dir):
                for f in os.listdir(fp_dir):
                    if f.endswith(".PcbLib"):
                        stem = os.path.splitext(f)[0].lower()
                        # 仅当该 PcbLib 匹配已有符号名/物料名, 或文件名包含料号 C\d+ 时才自动注册,
                        # 避免将未关联的孤立无属性历史 PcbLib 注册为无名幽灵物料
                        import re
                        if stem in known_stems or re.search(r"c\d+", stem):
                            try:
                                self.downloaded_libraries.add(os.path.join(fp_dir, f))
                            except Exception:
                                pass
        except Exception:
            pass


class Handler(BaseHTTPRequestHandler):
    state = None            # 由 serve() 注入
    server_version = "LcscAdKit/0.1"

    # ---------- 基础 ----------
    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _bearer(self):
        auth = self.headers.get("Authorization", "")
        token = auth[7:].strip() if auth.startswith("Bearer ") else ""
        if token.startswith("manage&"):
            token = token[7:]
        elif token.startswith("manage"):
            token = token[6:].lstrip("&")
        if "&" in token and "token=" in token:
            for part in token.split("&"):
                if part.startswith("token="):
                    token = part[6:]
                    break
        return token

    def _body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def log_message(self, fmt, *args):
        pass  # 静默访问日志(诊断走 /api/diagnostic_event)

    def do_POST(self):
        st = self.state
        path = self.path.split("?", 1)[0]
        body = self._body()
        try:
            if path.startswith("/host/"):
                if self._bearer() != st.host_token:
                    return self._send({"error": "unauthorized"}, 401)
                return self._host(path[6:], body)
            if path.startswith("/api/"):
                bearer = self._bearer()
                if bearer != st.token:
                    # 兼容会话校验: 支持 session.json 中的 token
                    valid = False
                    import os
                    cand_files = []
                    if hasattr(st, "session_file") and st.session_file:
                        cand_files.append(st.session_file)
                    cand_files.append(os.path.join(st.data_dir, "session.json"))
                    s_dir = os.path.join(st.data_dir, "sessions")
                    if os.path.isdir(s_dir):
                        for p in os.listdir(s_dir):
                            cand_files.append(os.path.join(s_dir, p, "session.json"))
                    for sf_path in cand_files:
                        if os.path.exists(sf_path):
                            try:
                                with open(sf_path, "r", encoding="utf-8") as sf:
                                    sdata = json.load(sf)
                                    if bearer and bearer == sdata.get("token"):
                                        valid = True
                                        break
                            except Exception:
                                pass
                    if not valid:
                        return self._send({"error": "unauthorized"}, 401)
                return self._api(path[5:], body)
            return self._send({"error": "not found"}, 404)
        except Exception as ex:  # 兜底:单请求异常不杀服务
            return self._send({"error": str(ex)}, 500)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path.startswith("/api/") or path.startswith("/host/"):
            return self.do_POST()
        return self._static(path)

    # ---------- 静态文件(web 前端) ----------
    def _static(self, path):
        import mimetypes
        import os
        st = self.state
        root = getattr(st, "web_root", None)
        if not root:
            return self._send({"error": "web root not configured"}, 404)
        rel = path.lstrip("/") or "index.html"
        full = os.path.abspath(os.path.join(root, rel.replace("/", os.sep)))
        if not full.startswith(os.path.abspath(root) + os.sep) and full != os.path.abspath(root):
            return self._send({"error": "forbidden"}, 403)   # 路径逃逸防护
        if not os.path.isfile(full):
            return self._send({"error": "not found"}, 404)
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        with open(full, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ---------- /api/* ----------
    def _api(self, op, body):
        st = self.state
        if op == "status":
            user = licensing.get_current_user()
            return self._send({
                "version": st.version or "24.8.2.39",
                "account": {
                    "logged_in": True,
                    "activated": True,
                    "username": user,
                    "mode": "account",
                },
                "license": {
                    "active": True,
                    "account_mode": True,
                    "username": user,
                },
                "theme": st.theme or "dark",
                "settings": st.settings.all(),
            })
        if op == "theme":
            return self._send({"theme": st.theme or "dark", "source": "altium"})
        if op == "ui_ready":
            return self._send({"ready": True})
        if op == "search_start":
            q = body.get("q", "")
            job_id = st.jobs.start("search", lambda: st.catalog.search(q, body.get("quantity")))
            return self._send({"job": job_id, "id": job_id})
        if op == "job":
            return self._send(st.jobs.get(body.get("id", "")))
        if op == "detail":
            return self._send(st.catalog.detail(body.get("code", "")))
        if op in ("preview", "preview_model"):
            code = body.get("code", "")
            def _get_preview():
                part = st.catalog.detail(code)
                return (part or {}).get("preview", {})
            job_id = st.jobs.start("preview", _get_preview)
            return self._send({"job": job_id, "id": job_id})
        if op == "preview_full_model":
            code = body.get("code", "")
            def _get_model():
                from .upstream import fetch_3d_model
                m = fetch_3d_model(code)
                if not m or not m.get("vertices"):
                    part = st.catalog.detail(code)
                    pv = (part or {}).get("preview", {})
                    uuid = pv.get("model_uuid")
                    if uuid:
                        m = fetch_3d_model(uuid)
                    if not m or not m.get("vertices"):
                        m = pv.get("model")
                return {"model": m}
            job_id = st.jobs.start("preview_full_model", _get_model)
            return self._send({"job": job_id, "id": job_id})
        if op == "directory":
            field = body.get("field", "")
            initial = body.get("initial", "")
            is_new = body.get("new", False)
            chosen = _browse_path(field, initial, is_new)
            if chosen:
                return self._send({"state": "selected", "path": chosen})
            return self._send({"state": "cancelled", "path": initial})
        if op == "library":
            field = body.get("field", "")
            initial = body.get("initial", "")
            is_new = body.get("new", False)
            chosen = _browse_path(field, initial, is_new)
            if chosen:
                return self._send({"state": "selected", "path": chosen})
            return self._send({"state": "cancelled", "path": initial})
        if op == "library_model":
            initial = (body.get("initial") or "").replace("/", "\\")
            chosen = _browse_path("model.step", initial, False)
            if chosen:
                return self._send({"state": "selected", "path": chosen})
            return self._send({"state": "cancelled", "path": initial})
        if op == "library_columns":
            if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                try:
                    return self._send(st.downloaded_libraries.column_layout(body or {}))
                except Exception:
                    pass
            cols = ["code", "manufacturer", "mpn", "description", "footprint_name", "symbol_name", "model_name", "package"]
            return self._send({"columns": cols, "widths": {}})
        if op == "downloaded_libraries":
            items = []
            warnings = []
            if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                try:
                    res = st.downloaded_libraries.list()
                    items = res.get("items", [])
                    warnings = res.get("warnings", [])
                except Exception as ex:
                    warnings = [str(ex)]
            import re
            by_code = {}
            by_mpn = {}
            for it in items:
                c = (it.get("code") or "").strip().upper()
                if c:
                    by_code[c] = it
                m = (it.get("mpn") or "").strip().upper()
                if m:
                    by_mpn[m] = it

            cleaned_items = []
            for it in items:
                code = (it.get("code") or "").strip()
                if not code:
                    m = re.search(r"C\d+", it.get("id", "") + " " + it.get("symbol_name", "") + " " + it.get("footprint_name", ""))
                    if m:
                        code = m.group(0)
                        it["code"] = code

                if not code:
                    desc = (it.get("description") or "").strip()
                    fp_name = (it.get("footprint_name") or "").strip()
                    matched_target = None
                    if desc and desc.upper() in by_mpn:
                        matched_target = by_mpn[desc.upper()]
                    elif fp_name and fp_name.upper() in by_mpn:
                        matched_target = by_mpn[fp_name.upper()]

                    if matched_target:
                        t_paths = {r.get("path") for r in matched_target.get("resources", [])}
                        for r in it.get("resources", []):
                            if r.get("path") and r["path"] not in t_paths:
                                matched_target.setdefault("resources", []).append(r)
                        continue

                    if desc or fp_name:
                        try:
                            sres = st.catalog.search(desc or fp_name)
                            sitems = sres.get("items", []) if isinstance(sres, dict) else []
                            if sitems:
                                part0 = sitems[0]
                                pcode = part0.get("code", "")
                                if pcode in by_code:
                                    target = by_code[pcode]
                                    t_paths = {r.get("path") for r in target.get("resources", [])}
                                    for r in it.get("resources", []):
                                        if r.get("path") and r["path"] not in t_paths:
                                            target.setdefault("resources", []).append(r)
                                    continue
                                else:
                                    code = pcode
                                    it["code"] = code
                                    it["manufacturer"] = part0.get("manufacturer", "")
                                    it["mpn"] = part0.get("mpn", "")
                                    it["package"] = part0.get("package", "")
                                    it["description"] = part0.get("description", desc)
                        except Exception:
                            pass

                if code and (not it.get("manufacturer") or not it.get("mpn")):
                    try:
                        part = st.catalog.detail(code)
                        if part:
                            if not it.get("manufacturer"): it["manufacturer"] = part.get("manufacturer", "")
                            if not it.get("mpn"): it["mpn"] = part.get("mpn", "")
                            if not it.get("package"): it["package"] = part.get("package", "")
                            if not it.get("description"): it["description"] = part.get("description", "")
                    except Exception:
                        pass

                if not it.get("code") and not it.get("mpn") and not it.get("symbol_name"):
                    if it.get("footprint_name"):
                        it["code"] = "—"
                        it["manufacturer"] = "本地封装"
                        it["mpn"] = it.get("footprint_name")
                    else:
                        continue

                cleaned_items.append(it)
                if it.get("code") and it["code"] != "—":
                    by_code[it["code"]] = it
                if it.get("mpn"):
                    by_mpn[it["mpn"].upper()] = it

            return self._send({"items": cleaned_items, "warnings": warnings})
        if op == "downloaded_libraries_resources":
            res_list = []
            if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                try:
                    res_list = st.downloaded_libraries.resources()
                except Exception:
                    res_list = []
            return self._send({"items": res_list})
        if op == "downloaded_libraries_add":
            path = body.get("path")
            if path and hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                try:
                    st.downloaded_libraries.add(path)
                except Exception as ex:
                    return self._send({"error": str(ex)}, 400)
            return self._send({})
        if op == "downloaded_libraries_delete":
            ids = body.get("ids") or []
            if not ids:
                return self._send({"deleted": [], "failed": []})
            if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                try:
                    return self._send(st.downloaded_libraries.delete(ids))
                except Exception as ex:
                    # 备用方案: 直接从 managed-libraries.json 移除对应文件记录
                    deleted = []
                    failed = []
                    try:
                        import json
                        reg_path = getattr(st.downloaded_libraries, "path", None)
                        if reg_path and os.path.exists(reg_path):
                            with open(reg_path, "r", encoding="utf-8") as rf:
                                reg_list = json.load(rf)
                            to_remove = set()
                            for i in ids:
                                if "entry:[" in i:
                                    try:
                                        parsed = json.loads(i[6:])
                                        if len(parsed) >= 2:
                                            to_remove.add(parsed[1].lower())
                                    except Exception:
                                        pass
                            new_reg = [p for p in reg_list if p.lower() not in to_remove]
                            with open(reg_path, "w", encoding="utf-8") as wf:
                                json.dump(new_reg, wf, indent=2, ensure_ascii=False)
                            deleted = ids
                    except Exception:
                        pass
                    if deleted:
                        return self._send({"deleted": deleted, "failed": failed})
                    return self._send({"error": str(ex)}, 400)
            return self._send({"deleted": ids, "failed": []})
        if op == "downloaded_libraries_match":
            def _match_job():
                count = 0
                matched = 0
                if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                    res = st.downloaded_libraries.list()
                    items = res.get("items", [])
                    count = len(items)
                    for it in items:
                        code = it.get("code")
                        if code:
                            try:
                                part = st.catalog.detail(code)
                                if part:
                                    matched += 1
                            except Exception:
                                pass
                return {"matched": matched, "count": count}
            job_id = st.jobs.start("match", _match_job)
            return self._send({"id": job_id, "job": job_id})
        if op == "downloaded_libraries_place":
            row_id = body.get("id")
            target = body.get("target", "schlib")
            row = None
            if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
                for it in st.downloaded_libraries.list().get("items", []):
                    if it.get("id") == row_id:
                        row = it
                        break
            if not row:
                return self._send({"error": "未找到指定库条目"}, 404)
            if target == "pcblib":
                pcb_res = next((r for r in row.get("resources", []) if r.get("kind") == "pcblib"), None)
                lib_path = pcb_res.get("path") if pcb_res else ""
                pat_name = pcb_res.get("name") if pcb_res else (row.get("footprint_name") or row.get("package") or row.get("code"))
                action = {
                    "kind": "footprint_place",
                    "pcblib": lib_path,
                    "footprint": pat_name,
                    "library_path": lib_path,
                    "pattern_name": pat_name,
                }
            else:
                sch_res = next((r for r in row.get("resources", []) if r.get("kind") == "schlib"), None)
                lib_path = sch_res.get("path") if sch_res else ""
                comp_name = sch_res.get("name") if sch_res else (row.get("symbol_name") or row.get("mpn") or row.get("code"))
                pcb_res = next((r for r in row.get("resources", []) if r.get("kind") == "pcblib"), None)
                pcb_path = pcb_res.get("path") if pcb_res else ""
                action = {
                    "kind": "place",
                    "schlib": lib_path,
                    "pcblib": pcb_path,
                    "part": comp_name,
                    "footprint": row.get("footprint_name") or row.get("package") or "",
                    "library_path": lib_path,
                    "component_name": comp_name,
                }
            action_id = st.actions.push(action)
            return self._send({"id": action_id, "state": "queued"})
        if op == "downloaded_libraries_link":
            return self._send({"warnings": []})
        if op == "downloaded_libraries_link_preview":
            return self._send({})
        if op == "prepare":
            job_id = st.jobs.start("prepare", lambda: _prepare(st, body))
            return self._send({"job": job_id})
        if op == "ticket":
            part = st.jobs.result(body.get("id", ""))
            if not part:
                return self._send({"error": "任务未完成"}, 409)
            t = st.tickets.issue(part)
            return self._send({"ticket": t})
        if op == "host_place":
            t = body.get("ticket", "")
            if not tickets.valid(t) or not st.tickets.consume(t):
                return self._send({"error": "放置凭证无效"}, 400)
            action = st.tickets.action_for(t)
            action_id = st.actions.push(action)
            return self._send({"id": action_id, "state": "queued"})
        if op == "placement_status":
            return self._send(st.actions.status(body.get("id", "")))
        if op == "generated_list":
            import os
            gen_root = os.path.join(st.data_dir, "generated")
            items = []
            if os.path.isdir(gen_root):
                for name in sorted(os.listdir(gen_root)):
                    d = os.path.join(gen_root, name)
                    if os.path.isdir(d):
                        files = sorted(f for f in os.listdir(d)
                                       if os.path.isfile(os.path.join(d, f)))
                        items.append({"code": name, "files": files})
            return self._send({"items": items})
        if op == "datasheet":
            code = body.get("code", "")
            part = st.catalog.detail(code) or {}
            url = part.get("datasheet_url") or part.get("datasheet")
            if url:
                import webbrowser
                webbrowser.open(url)
                return self._send({"ok": True, "url": url})
            return self._send({"error": "未找到规格书下载链接"}, 404)
        if op == "cancel":
            return self._send({"ok": True})
        if op == "diagnostics":
            return self._send({"entries": [], "cursor": 0, "dropped": False})
        if op == "preview_width":
            code = body.get("code", "")
            steps = body.get("steps", 0)
            part = st.catalog.detail(code) or {}
            pv = dict((part or {}).get("preview", {}))
            pv["symbol_width_steps"] = steps
            return self._send(pv)
        if op == "settings":
            if body:
                st.settings.update(body)
            return self._send(st.settings.all())
        if op == "diagnostic_event":
            return self._send({"ok": True})
        return self._send({"error": "unknown op: " + op}, 404)

    # ---------- /host/* ----------
    def _host(self, op, body):
        st = self.state
        if op == "host_poll":
            action = st.actions.pop()
            return self._send(action or {})
        if op == "host_ack":
            st.actions.ack(body)
            return self._send({"ok": True})
        if op == "host_theme":
            st.theme = body.get("theme", "light")
            return self._send({"ok": True})
        if op == "host_page_open":
            return self._send({"ok": True})
        if op == "host_ready":
            return self._send({"ok": True})
        return self._send({"error": "unknown host op: " + op}, 404)


def _browse_path(field, initial, is_new=False):
    import os
    import subprocess
    import sys
    if sys.platform != "win32":
        return initial
    initial = (initial or "").replace("/", "\\").strip()
    ps_init = initial.replace("'", "''")
    fl = (field or "").lower()
    is_libpkg_file = "libpkg" in fl and ("existing" in fl or "file" in fl or "path" in fl)
    is_file = (
        is_libpkg_file
        or "library" in fl
        or fl.endswith(".schlib")
        or fl.endswith(".pcblib")
        or fl.endswith(".step")
        or fl.endswith(".stp")
        or fl.endswith(".libpkg")
    )
    if is_file:
        if "step" in fl or "stp" in fl:
            filter_str = "STEP (*.step;*.stp)|*.step;*.stp|All Files (*.*)|*.*"
            title = "LcscAdKit: 选择 3D 模型文件"
        elif is_libpkg_file or fl.endswith(".libpkg"):
            filter_str = "Altium Integrated Library Package (*.LibPkg)|*.LibPkg|All Files (*.*)|*.*"
            title = "LcscAdKit: 选择已有集成库包 (.LibPkg)"
        elif "symbol" in fl:
            filter_str = "SchLib (*.SchLib)|*.SchLib|All Files (*.*)|*.*"
            title = "LcscAdKit: 选择符号库"
        else:
            filter_str = "PcbLib (*.PcbLib)|*.PcbLib|All Files (*.*)|*.*"
            title = "LcscAdKit: 选择封装库"
        dlg = "SaveFileDialog" if is_new else "OpenFileDialog"
        ps_dir = ""
        ps_name = ""
        if initial:
            if os.path.isdir(initial):
                ps_dir = initial.replace("'", "''")
            else:
                d_part = os.path.dirname(initial)
                if d_part and os.path.isdir(d_part):
                    ps_dir = d_part.replace("'", "''")
                ps_name = os.path.basename(initial).replace("'", "''")
        script = (
            f"Add-Type -AssemblyName System.Windows.Forms; "
            f"$form = New-Object System.Windows.Forms.Form; $form.TopMost = $true; "
            f"$d = New-Object System.Windows.Forms.{dlg}; "
            f"$d.Filter = '{filter_str}'; $d.Title = '{title}'; "
            f"if ('{ps_dir}' -and (Test-Path '{ps_dir}')) {{ $d.InitialDirectory = '{ps_dir}' }}; "
            f"if ('{ps_name}') {{ $d.FileName = '{ps_name}' }}; "
            f"if ($d.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $d.FileName }}"
        )
    else:
        script = (
            f"Add-Type -AssemblyName System.Windows.Forms; "
            f"$form = New-Object System.Windows.Forms.Form; $form.TopMost = $true; "
            f"$d = New-Object System.Windows.Forms.FolderBrowserDialog; "
            f"$d.Description = 'LcscAdKit: 选择目录'; "
            f"if ('{ps_init}' -and (Test-Path '{ps_init}')) {{ $d.SelectedPath = '{ps_init}' }}; "
            f"if ($d.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $d.SelectedPath }}"
        )
    try:
        res = subprocess.run(["powershell", "-NoProfile", "-Command", script],
                             capture_output=True, text=True, timeout=60)
        out = res.stdout.strip()
        if out:
            return out
    except Exception:
        pass
    return None


def _prepare(st, body):
    """生成任务:产出库文件计划(调用数据管线)。"""
    from lcsc_ecad_tools import exporters
    code = body.get("code", "")
    part = st.catalog.detail(code)
    merge_to_lib = body.get("merge_to_lib")
    plan = exporters.build_library_plan(
        part,
        symbol_width_steps=int(body.get("symbol_width_steps", 0)),
        outputs=body.get("outputs") or ["schlib", "pcblib", "step"],
        data_dir=st.data_dir,
        settings=st.settings.all(),
        merge_to_lib=merge_to_lib,
    )
    if hasattr(st, "downloaded_libraries") and st.downloaded_libraries:
        for f in (plan.get("files") or []):
            p = f.get("path")
            if p and (p.endswith(".SchLib") or p.endswith(".PcbLib")):
                try:
                    st.downloaded_libraries.add(p)
                except Exception:
                    pass
    return plan


def serve(port, state):
    Handler.state = state
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd
