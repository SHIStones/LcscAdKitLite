"""导出器:生成真实 Altium 库文件(SchLib/PcbLib/STEP)。"""
import glob
import hashlib
import json
import os
import pathlib
import re
import sys

from ..sources import lcsc_client as lc
from ..sources import easyeda_parser as ep
from .altium import schlib_writer, pcblib_writer


def _ensure_ocp():
    """确保加载 OpenCASCADE / cadquery_ocp 依赖环境。"""
    try:
        import OCP
        from OCP import Bnd
        return True
    except Exception:
        pass

    candidates = [
        r"C:\ProgramData\Altium\Altium Designer {E787FD0D-36D8-4F2E-8CB4-B094E4B03B65}\Extensions\iDesign AD\_internal",
    ]
    for p in glob.glob(r"C:\ProgramData\Altium\Altium Designer *\Extensions\iDesign AD\_internal"):
        if p not in candidates:
            candidates.append(p)
    cur_dir = os.path.dirname(os.path.abspath(__file__))
    candidates.append(os.path.abspath(os.path.join(cur_dir, "..", "..", "..", "..", "iDesign AD", "_internal")))

    for base in candidates:
        if os.path.isdir(base):
            cq_libs = os.path.join(base, "cadquery_ocp.libs")
            vtk_libs = os.path.join(base, "vtk.libs")
            ocp_dir = os.path.join(base, "OCP")
            try:
                if hasattr(os, "add_dll_directory"):
                    if os.path.isdir(cq_libs):
                        os.add_dll_directory(cq_libs)
                    if os.path.isdir(vtk_libs):
                        os.add_dll_directory(vtk_libs)
                    os.add_dll_directory(base)
                if ocp_dir not in sys.path:
                    sys.path.insert(0, ocp_dir)
                if base not in sys.path:
                    sys.path.insert(1, base)
                import OCP
                from OCP import Bnd
                return True
            except Exception:
                pass
    return False


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest().lower()


def _sanitize(name):
    clean = re.sub(r'[\/\\*?:"<>|]', "-", str(name or ""))
    return clean.strip(" .") or "PART"


def _extract_properties(part, comp, client, code):
    part = part or {}
    search_item = {}
    try:
        search_res = client.search_by_keyword(code)
        if search_res and isinstance(search_res, list):
            search_item = search_res[0] or {}
    except Exception:
        pass

    # 1. 厂商名称: 优先如 "MaxLinear(迈凌)"
    mfr = (
        comp.manufacturer
        or part.get("manufacturer")
        or search_item.get("manufacturer")
        or ""
    )

    # 2. 封装名称: 优先 "TSSOP-16_L5.0-W4.4-P0.65-LS6.4-BL"
    pkg = (
        search_item.get("footprint_title")
        or comp.package
        or part.get("package")
        or (comp.footprints[0].name if comp.footprints else "")
    )

    # 3. 规格书链接
    datasheet = (
        search_item.get("datasheet_url")
        or part.get("datasheet_url")
        or part.get("datasheet")
        or getattr(comp, "datasheet", "")
        or ""
    )

    # 4. MPN
    mpn = comp.mpn or search_item.get("mpn") or part.get("mpn") or code

    # 5. 单价 Cost
    cost = part.get("price") or ""
    if cost is not None and cost != "":
        try:
            cost = str(round(float(cost), 4))
        except Exception:
            cost = str(cost)
    else:
        cost = ""

    # 6. 特性 / 描述
    characteristic = (
        part.get("characteristic")
        or search_item.get("description")
        or part.get("description")
        or getattr(comp, "description", "")
        or ""
    )

    # 7. 容差
    tolerance = part.get("tolerance") or ""

    # 8. 阻值/容值/值
    value = part.get("value") or ""

    # 如果是无源被动元件且 value/tolerance 仍为空，尝试从 description 中二次解析
    desc = search_item.get("description") or part.get("description") or ""
    if desc and (not value or not tolerance or not characteristic):
        for chunk in desc.split(";"):
            if ":" in chunk:
                k_d, v_d = chunk.split(":", 1)
                k_d, v_d = k_d.strip(), v_d.strip()
                if not value and k_d in ("容值", "阻值", "感值", "标称值"):
                    value = v_d
                elif not tolerance and k_d in ("精度", "公差", "容差"):
                    tolerance = v_d
                elif not characteristic and k_d in ("额定电压", "工作电压", "反向耐压"):
                    characteristic = v_d

    props = {
        "LCSC": code,
        "MPN": mpn,
        "Manufacturer": mfr,
        "Datasheet": datasheet,
        "Value": value,
        "Cost": cost,
        "Currency": "CNY",
        "Source": "嘉立创EDA/EasyEDA官方库",
        "SourceURL": "https://lceda.cn/",
        "EasyEDAURL": "https://easyeda.com/",
        "Characteristic": characteristic,
        "Tolerance": tolerance,
        "Package": pkg,
    }
    return props


def _extract_model_outline_center_mm(snap):
    """从 EasyEDA footprint 中的 outline3D SVGNODE 提取真实 2D 中心 (mm)。"""
    try:
        raw_fp = getattr(snap, "raw_footprint_json", None)
        if not raw_fp:
            return 0.0, 0.0
        fp_json = json.loads(raw_fp) if isinstance(raw_fp, str) else raw_fp
        shapes = fp_json.get("shape", []) if isinstance(fp_json, dict) else []
        for s in shapes:
            if "SVGNODE" in s and "outline3D" in s:
                prefix = "SVGNODE~"
                node_str = s[len(prefix):] if s.startswith(prefix) else s
                node = json.loads(node_str)
                all_xs = []
                all_ys = []
                for child in node.get("childNodes", []):
                    pts_str = child.get("attrs", {}).get("points", "")
                    if pts_str:
                        tokens = [float(val) for val in pts_str.split() if val.strip()]
                        all_xs.extend(tokens[0::2])
                        all_ys.extend(tokens[1::2])
                if all_xs and all_ys:
                    center_x_easy = (min(all_xs) + max(all_xs)) / 2.0
                    center_y_easy = (min(all_ys) + max(all_ys)) / 2.0
                    cx_mm = (center_x_easy - 4000.0) * 0.254
                    cy_mm = (3000.0 - center_y_easy) * 0.254
                    if abs(cx_mm) < 25.0 and abs(cy_mm) < 25.0:
                        return cx_mm, cy_mm
    except Exception:
        pass
    return 0.0, 0.0


def _extract_model_rotation_from_svgnode(snap):
    """从 EasyEDA footprint 中的 outline3D SVGNODE 提取 3D 旋转角度 (rx, ry, rz)。"""
    try:
        raw_fp = getattr(snap, "raw_footprint_json", None)
        if not raw_fp:
            return 0.0, 0.0, 0.0
        fp_json = json.loads(raw_fp) if isinstance(raw_fp, str) else raw_fp
        shapes = fp_json.get("shape", []) if isinstance(fp_json, dict) else []
        for s in shapes:
            if "SVGNODE" in s and "outline3D" in s:
                prefix = "SVGNODE~"
                node_str = s[len(prefix):] if s.startswith(prefix) else s
                node = json.loads(node_str)
                rot_str = (node.get("attrs") or {}).get("c_rotation") or ""
                if rot_str:
                    parts = [float(x.strip()) for x in rot_str.split(",") if x.strip()]
                    if len(parts) == 3:
                        return parts[0], parts[1], parts[2]
                    elif len(parts) == 1:
                        return 0.0, 0.0, parts[0]
    except Exception:
        pass
    return 0.0, 0.0, 0.0


def build_library_plan(part, symbol_width_steps=0, outputs=None, data_dir=None, settings=None, merge_to_lib=None):
    """生成任务主体:产出真正的 Altium 二进制库文件(SchLib/PcbLib/STEP)，并支持同时合并入指定器件库。"""
    raw_outputs = list(outputs or ["schlib", "pcblib", "step"])
    part = part or {}
    settings = settings or {}
    code = part.get("code", "UNKNOWN")

    merge_enabled = bool(settings.get("merge_libraries", False)) if merge_to_lib is None else bool(merge_to_lib)
    # 开启「合并到库」时确保符号与封装均被生成，以完整并入目标器件库
    eff_outputs = list(raw_outputs)
    if merge_enabled:
        if "schlib" not in eff_outputs:
            eff_outputs.append("schlib")
        if "pcblib" not in eff_outputs:
            eff_outputs.append("pcblib")

    fallback_dir = pathlib.Path(os.path.join(data_dir or ".", "generated", code))
    fallback_dir.mkdir(parents=True, exist_ok=True)

    symbol_dir_str = settings.get("symbol_dir")
    footprint_dir_str = settings.get("footprint_dir")
    model_dir_str = settings.get("model_dir")

    def _resolve_dir(d_str, fallback):
        if d_str:
            try:
                p = pathlib.Path(d_str)
                p.mkdir(parents=True, exist_ok=True)
                return p
            except Exception:
                pass
        return fallback

    sch_out_dir = _resolve_dir(symbol_dir_str, fallback_dir)
    pcb_out_dir = _resolve_dir(footprint_dir_str, fallback_dir)
    step_out_dir = _resolve_dir(model_dir_str, fallback_dir)

    auto_bind = bool(settings.get("auto_bind_3d", False))

    client = lc.LcscClient()
    snap = client.fetch_snapshot(code)
    safe_name = _sanitize(part.get("mpn") or part.get("title") or code)

    comp = None
    if _ensure_ocp():
        try:
            comp = ep.build_component_ir(snap, safe_name, include_3d_placement=True)
        except Exception as ocp_err:
            print(f"[exporters] build_component_ir with 3d warning: {ocp_err}")
            comp = None
    if comp is None:
        comp = ep.build_component_ir(snap, safe_name, include_3d_placement=False)

    # 优先解析标准化封装名称 (如 DFN-16_L5.0-W3.0-P0.50-BL-EP -> DFN-16_L5R0-W3R0-P0R50-BL-EP)
    raw_fp = part.get("footprint_title") or comp.package
    if not raw_fp:
        try:
            search_res = client.search_by_keyword(code)
            if search_res:
                raw_fp = search_res[0].get("footprint_title") or search_res[0].get("package")
        except Exception:
            pass
    if not raw_fp:
        raw_fp = part.get("package")
    if not raw_fp and comp.footprints:
        raw_fp = comp.footprints[0].name
    if not raw_fp:
        raw_fp = code

    try:
        from ..ui.footprint_naming import standard_footprint_name
        std_fp = standard_footprint_name(raw_fp)
    except Exception:
        std_fp = re.sub(r'(\d+)\.(\d+)', r'\1R\2', str(raw_fp))
    safe_fp = _sanitize(std_fp)

    comp_footprint = None
    if comp.footprints:
        import dataclasses
        comp_footprint = dataclasses.replace(comp.footprints[0], name=safe_fp)

    # 准备 3D STEP 数据（合并封装时是否包含 3D 模型严格由 auto_bind 控制）
    need_step = ("step" in eff_outputs) or auto_bind
    step_bytes = getattr(snap, "step_bytes", None)
    if need_step and not step_bytes:
        model_uuid = getattr(snap, "model_uuid", None)
        if not model_uuid:
            try:
                search_res = client.search_by_keyword(code)
                if search_res:
                    model_uuid = search_res[0].get("model_uuid")
            except Exception:
                pass
        if model_uuid:
            try:
                import urllib.request
                url = f"https://modules.lceda.cn/qAxj6KHrDKw4blvCG8QJPs7Y/{model_uuid}"
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=15) as resp:
                    if resp.status == 200:
                        step_bytes = resp.read()
            except Exception as step_err:
                print(f"[exporters] step download warning: {step_err}")

    # 若开启自动绑定 3D 封装且拥有 3D 数据，配置 models_3d
    if auto_bind and comp_footprint and step_bytes:
        import dataclasses
        if comp_footprint.models_3d:
            # 1. 规范化 scale 为 1.0：Altium Designer 的 PcbLib STEP 嵌入模型不支持各向异性缩放
            # 若保留 EasyEDA 微小缩放 (例如 0.9626)，pcblib_writer 会抛出 ExportError 导致 PcbLib 生成失败
            # 2. 检查并纠正 2D 坐标偏移 (x_mm, y_mm)：
            # 在 EasyEDA 中，部分器件的 SVGNODE c_origin 并非绝对画布坐标 (如 (254, -188) 或 (400, 300))，
            # easyeda_parser 盲目减去 (4000, 3000) 会导致算出的 x_mm, y_mm 达到 -951mm、-914mm 等异常值 (离原点近 1 米)，
            # 从而导致 3D 模型在 Altium 中漂移到画布外而无法在属性栏 3D 预览中显示。
            normalized_models = []
            for m in comp_footprint.models_3d:
                cur_x = m.x_mm
                cur_y = m.y_mm
                if abs(cur_x) > 20.0 or abs(cur_y) > 20.0:
                    outline_cx, outline_cy = _extract_model_outline_center_mm(snap)
                    cur_x = outline_cx
                    cur_y = outline_cy

                normalized_models.append(
                    dataclasses.replace(
                        m,
                        embedded=True,
                        source_path=safe_name + ".step",
                        x_mm=cur_x,
                        y_mm=cur_y,
                        scale_x=1.0,
                        scale_y=1.0,
                        scale_z=1.0,
                    )
                )
            comp_footprint = dataclasses.replace(comp_footprint, models_3d=tuple(normalized_models))
        else:
            model_uuid = getattr(snap, "model_uuid", "") or ""
            outline_cx, outline_cy = _extract_model_outline_center_mm(snap)
            rx, ry, rz = _extract_model_rotation_from_svgnode(snap)
            m3d = ep.Model3DIR(
                source_path=safe_name + ".step",
                content_hash=model_uuid,
                x_mm=outline_cx,
                y_mm=outline_cy,
                z_mm=0.0,
                rotation_x=rx,
                rotation_y=ry,
                rotation_z=rz,
                scale_x=1.0,
                scale_y=1.0,
                scale_z=1.0,
                embedded=True,
                external=False,
            )
            comp_footprint = dataclasses.replace(comp_footprint, models_3d=(m3d,))

    sch_path = None
    pcb_path = None
    step_path = None
    files_info = []

    # 1. 生成 PcbLib (先于 SchLib 生成，以便 SchLib 中记录完整有效路径)
    if "pcblib" in eff_outputs and comp_footprint:
        try:
            pcb_file = pcblib_writer.write_pcblib(
                footprint=comp_footprint,
                component=comp,
                staging_dir=pcb_out_dir,
                name=safe_fp,
                step_bytes=step_bytes if (auto_bind and step_bytes) else None,
            )
            pcb_path = str(pcb_file)
            files_info.append({"path": pcb_path, "sha256": _sha256(pcb_path)})
        except Exception as ex:
            import traceback
            traceback.print_exc()
            # 容错降级：若因 3D 嵌入失败，自动降级回退生成纯 2D PcbLib，确保 PcbLib 文件必定存在
            if auto_bind and step_bytes:
                try:
                    print(f"[exporters] 嵌入 3D 失败，回退生成 2D PcbLib: {ex}")
                    import dataclasses
                    fp_2d = dataclasses.replace(comp_footprint, models_3d=())
                    pcb_file = pcblib_writer.write_pcblib(
                        footprint=fp_2d,
                        component=comp,
                        staging_dir=pcb_out_dir,
                        name=safe_fp,
                        step_bytes=None,
                    )
                    pcb_path = str(pcb_file)
                    files_info.append({"path": pcb_path, "sha256": _sha256(pcb_path)})
                except Exception as ex2:
                    traceback.print_exc()

    # 2. 生成 SchLib
    if "schlib" in eff_outputs and comp.symbol_units:
        try:
            sch_file = schlib_writer.write_schlib(
                symbol=comp.symbol_units[0],
                component=comp,
                staging_dir=sch_out_dir,
                name=safe_name,
                footprint_name=safe_fp,
                symbol_width_steps=symbol_width_steps or 0,
            )
            sch_path = str(sch_file)

            # 注入 Altium 原理图参数，并将 ModelDatafile0 指向配置目录下的具体 PcbLib 路径
            target_pcb_full = pcb_path or str(pcb_out_dir / (safe_fp + ".PcbLib"))
            props = _extract_properties(part, comp, client, code)
            try:
                from . import altium_merge
                altium_merge.enrich_schlib(pathlib.Path(sch_path), safe_name, props, target_pcb_full)
            except Exception as sp_err:
                print(f"[exporters] symbol enrich warning: {sp_err}")

            files_info.append({"path": sch_path, "sha256": _sha256(sch_path)})
        except Exception as ex:
            import traceback
            traceback.print_exc()

    # 3. 下载并保存 3D 模型 (.step)
    if "step" in eff_outputs and step_bytes:
        try:
            step_file = step_out_dir / (safe_name + ".step")
            with open(step_file, "wb") as sf:
                sf.write(step_bytes)
            step_path = str(step_file)
            files_info.append({"path": step_path, "sha256": _sha256(step_path)})
        except Exception as step_err:
            print(f"[exporters] step write warning: {step_err}")

    # 4. 放置时同时合并到用户指定的器件库（支持 .LibPkg 集成库包或 .SchLib/.PcbLib，参考 SeEx）
    final_sch = sch_path or str(sch_out_dir / (safe_name + ".SchLib"))
    final_pcb = pcb_path or str(pcb_out_dir / (safe_fp + ".PcbLib"))
    final_step = step_path or str(step_out_dir / (safe_name + ".step"))

    merge_result = None
    if merge_enabled:
        from . import altium_merge, libpkg as libpkg_mod

        merge_mode = str(settings.get("merge_mode") or "").strip().lower()
        symbol_library = str(settings.get("symbol_library") or "").strip()
        footprint_library = str(settings.get("footprint_library") or "").strip()
        libpkg_dir = str(settings.get("merge_libpkg_dir") or "").strip()
        libpkg_name = str(settings.get("merge_libpkg_name") or "立创器件库").strip()
        libpkg_existing = str(settings.get("merge_libpkg_existing") or "").strip()
        merge_overwrite = bool(settings.get("merge_overwrite", True))

        if not merge_mode:
            merge_mode = "files" if (symbol_library or footprint_library) else "libpkg"

        sch_src = pathlib.Path(sch_path) if sch_path else None
        pcb_src = pathlib.Path(pcb_path) if pcb_path else None

        if merge_mode == "libpkg":
            if not libpkg_dir and not libpkg_existing:
                raise ValueError("已开启「合并到库」，请先在「设置 -> 保存位置」设置集成库包存放目录或选择已有 .LibPkg 文件")
            pkg_paths = libpkg_mod.resolve(libpkg_dir, libpkg_name, libpkg_existing)
            merge_result = altium_merge.merge_into_target_libraries(
                sch_source=sch_src,
                pcb_source=pcb_src,
                lcsc_code=code,
                libpkg_paths=pkg_paths,
                overwrite=merge_overwrite,
            )
        else:
            if not symbol_library and not footprint_library:
                raise ValueError("已开启「合并到库」，请先在「设置 -> 保存位置」选择或新建目标符号库（SchLib）/封装库（PcbLib）")
            merge_result = altium_merge.merge_into_target_libraries(
                sch_source=sch_src,
                pcb_source=pcb_src,
                lcsc_code=code,
                target_sch_path=pathlib.Path(symbol_library) if symbol_library else None,
                target_pcb_path=pathlib.Path(footprint_library) if footprint_library else None,
                libpkg_paths=None,
                overwrite=merge_overwrite,
            )
        merge_result["auto_bind_3d"] = auto_bind

    plan = {
        "code": code,
        "part": safe_name,
        "libref": safe_name,
        "footprint": safe_fp,
        "schlib": final_sch,
        "pcblib": final_pcb,
        "step": final_step,
        "files": files_info,
        "outputs": eff_outputs,
        "merge_result": merge_result,
        "merge_schlib": (merge_result or {}).get("schlib", ""),
        "merge_pcblib": (merge_result or {}).get("pcblib", ""),
        "merge_libpkg": (merge_result or {}).get("libpkg", ""),
        "status": "generated" if files_info else "planned",
    }
    return plan
