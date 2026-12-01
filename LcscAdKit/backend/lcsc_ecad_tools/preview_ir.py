"""预览 IR:EasyEDA 文档 → 原版渲染器(preview.js / model-renderer.js)契约。

坐标系(与原版 preview.js 完全一致):
- 单位 mm,Y 向下(画布坐标);焊盘 x_mm/y_mm 为「中心」,矩形 x_mm/y_mm 为「左上」。
- 符号引脚:x_mm/y_mm = 电气端(热点),start_x_mm/start_y_mm = 体端。
  标注:预览端用 number_margin_mm(0.508=20mil)锚定,字号回退
  min(1.5, 间距*.58)(即原版校准算法)。
- 可见性:EasyEDA 名称/编号段首标志 '1'=显示,'0'=隐藏(实测 LM358=1 显示,
  电阻/二极管=0 隐藏,与原版截图一致)。
- 封装图层:1/2 铜,3/4 丝印,101 丝印(圆点),12/99/100/19 装配体(原版不渲染)。
"""
import json
import math
import re

from .sources import easyeda_parser as ep

UNIT_MM = 0.254          # 1 EasyEDA 单位 = 10 mil
NUMBER_MARGIN_MM = 0.508  # 20 mil 编号边距(原版校准值)

# EasyEDA 图层号 → 原版层名(preview.js shapeColor 按层名取色)
_LAYERS = {
    "1": "top_copper", "2": "bottom_copper",
    "3": "top_silk", "4": "bottom_silk",
    "5": "top_paste", "6": "bottom_paste",
    "7": "top_solder_mask", "8": "bottom_solder_mask",
    "10": "board_outline", "11": "multi",
    "101": "top_silk",
}
_SKIP_REGION_LAYERS = {"12", "19", "99", "100"}


def _f(value, default=0.0):
    try:
        return float(value)
    except Exception:
        return default


def _mm(value):
    return round(_f(value) * UNIT_MM, 5)


def _pts(flat):
    return [[flat[i], flat[i + 1]] for i in range(0, len(flat) - 1, 2)]


def _parse_points(text):
    nums = []
    for tok in (text or "").replace(",", " ").split():
        try:
            nums.append(float(tok))
        except ValueError:
            pass
    return _pts(nums) if len(nums) >= 4 and len(nums) % 2 == 0 else []


def _path_points(d):
    """SVG 路径(M/m/L/l/H/h/V/v/A/a/C/c/Z)→ 顶点列表(EasyEDA 单位)。"""
    points = []
    cur = [0.0, 0.0]
    start = [0.0, 0.0]
    tokens = re.findall(r"[MmLlHhVvAaZzCcQqSsTt]|-?\d*\.?\d+(?:e-?\d+)?", (d or "").strip())
    i = 0
    cmd = ""
    while i < len(tokens):
        tok = tokens[i]
        if tok.isalpha():
            cmd = tok
            i += 1
            if cmd in "Zz":
                cur = list(start)
            continue
        if cmd in "Mm":
            if i + 1 >= len(tokens):
                break
            x, y = _f(tokens[i]), _f(tokens[i + 1])
            if cmd == "m":
                x, y = cur[0] + x, cur[1] + y
            cur = [x, y]
            start = list(cur)
            points.append(list(cur))
            cmd = "L" if cmd == "M" else "l"
            i += 2
        elif cmd in "Ll":
            if i + 1 >= len(tokens):
                break
            x, y = _f(tokens[i]), _f(tokens[i + 1])
            if cmd == "l":
                x, y = cur[0] + x, cur[1] + y
            cur = [x, y]
            points.append(list(cur))
            i += 2
        elif cmd in "Hh":
            x = _f(tokens[i])
            if cmd == "h":
                x = cur[0] + x
            cur[0] = x
            points.append(list(cur))
            i += 1
        elif cmd in "Vv":
            y = _f(tokens[i])
            if cmd == "v":
                y = cur[1] + y
            cur[1] = y
            points.append(list(cur))
            i += 1
        elif cmd in "Aa":
            if i + 6 < len(tokens):
                rx = _f(tokens[i])
                ry = _f(tokens[i + 1])
                rot = _f(tokens[i + 2])
                large = _f(tokens[i + 3])
                sweep = _f(tokens[i + 4])
                x = _f(tokens[i + 5])
                y = _f(tokens[i + 6])
                if cmd == "a":
                    x, y = cur[0] + x, cur[1] + y
                try:
                    arc_pts = ep._svg_arc_points(tuple(cur), [rx, ry, rot, large, sweep, x, y])
                    for pt in arc_pts:
                        points.append([pt[0], pt[1]])
                except Exception:
                    points.append([x, y])
                cur = [x, y]
                i += 7
            else:
                break
        elif cmd in "Cc":
            if i + 5 < len(tokens):
                x = _f(tokens[i + 4])
                y = _f(tokens[i + 5])
                if cmd == "c":
                    x, y = cur[0] + x, cur[1] + y
                cur = [x, y]
                points.append(list(cur))
                i += 6
            else:
                break
        elif cmd in "QqSsTt":
            if i + 3 < len(tokens):
                x = _f(tokens[i + 2])
                y = _f(tokens[i + 3])
                cur = [x, y]
                points.append(list(cur))
                i += 4
            else:
                break
        else:
            i += 1
    return points


def _path_end(d, sx, sy):
    pts = _path_points(d)
    if pts:
        return pts[-1]
    return [sx, sy]


# ---------------------------------------------------------------- 符号

def parse_symbol_preview(doc):
    """EasyEDA 符号文档 → preview.js 的 symbol IR(mm, Y 向下)。优先使用标准 SymbolIR 归一化。"""
    try:
        return _parse_symbol_normalized(doc)
    except Exception:
        pass
    return _parse_symbol_raw_shapes(doc)


def _parse_symbol_normalized(doc):
    from lcsc_ecad_tools.sources.easyeda_parser import parse_symbol_json
    from lcsc_ecad_tools.models import symbol_layout as slay
    from lcsc_ecad_tools.models.symbol_ir import GraphicKind

    c_para = (doc.get("head") or {}).get("c_para") or {}
    prefix = str(c_para.get("pre", "U")).rstrip("?") or "U"

    raw_bytes = json.dumps(doc).encode("utf-8")
    sym_ir = parse_symbol_json(raw_bytes)
    try:
        norm_ir = slay.normalize_symbol_for_altium(sym_ir, locator_style="solid")
        filled_ir = slay.symbol_body_fill(norm_ir, True)
    except Exception:
        filled_ir = sym_ir

    units = []
    for u in filled_ir.units:
        pins = []
        for p in u.pins:
            px, py = p.position_mm
            length = p.length_mm or 5.08
            ori = (p.orientation or "left").lower()
            if ori == "left":
                sx, sy = px + length, py
            elif ori == "right":
                sx, sy = px - length, py
            elif ori == "up":
                sx, sy = px, py + length
            elif ori == "down":
                sx, sy = px, py - length
            else:
                sx, sy = px, py
            num = p.export_number or p.source_number or ""
            name = p.export_name or p.source_name or ""
            pins.append({
                "x_mm": round(px, 4), "y_mm": round(py, 4),
                "start_x_mm": round(sx, 4), "start_y_mm": round(sy, 4),
                "number": str(num), "name": str(name),
                "export_name": str(name), "source_name": str(name),
                "number_visible": bool(p.number_visible),
                "name_visible": bool(p.name_visible),
                "body_visible": True,
                "dot": False,
                "number_margin_mm": NUMBER_MARGIN_MM,
            })

        rectangles, circles, polylines, texts = [], [], [], []
        for g in u.graphics:
            if g.kind == GraphicKind.RECT:
                pts = g.points_mm
                if len(pts) >= 2:
                    x1, y1 = pts[0]
                    x2, y2 = pts[1]
                    min_x, max_x = min(x1, x2), max(x1, x2)
                    min_y, max_y = min(y1, y2), max(y1, y2)
                    is_body = (g.layer == "symbol_body")
                    rectangles.append({
                        "x_mm": round(min_x, 4),
                        "y_mm": round(min_y, 4),
                        "w_mm": round(max_x - min_x, 4),
                        "h_mm": round(max_y - min_y, 4),
                        "stroke_color": "#800000" if is_body else "#0000ff",
                        "border_width": 1,
                        "background_fill": is_body,
                        "filled": True if is_body else bool(g.filled),
                        "fill_color": "#ffffb0" if is_body else "#ffffb0",
                    })
            elif g.kind == GraphicKind.CIRCLE:
                pts = g.points_mm
                cx, cy = pts[0] if pts else (0, 0)
                r = g.radius_mm or 0.254
                is_loc = (g.layer == "symbol_locator")
                circles.append({
                    "cx_mm": round(cx, 4), "cy_mm": round(cy, 4),
                    "rx_mm": round(r, 4), "ry_mm": round(r, 4),
                    "radius_mm": round(r, 4),
                    "stroke_color": "#800000" if is_loc else "#0000ff",
                    "fill_color": "#800000" if is_loc else "#0000ff",
                    "filled": True if is_loc else bool(g.filled),
                })
            elif g.kind == GraphicKind.POLYLINE:
                pts = [[round(x, 4), round(y, 4)] for x, y in g.points_mm]
                closed = len(pts) > 2 and pts[0] == pts[-1]
                polylines.append({
                    "points_mm": pts,
                    "stroke_color": "#0000ff",
                    "fill_color": "#0000ff",
                    "width_mm": round(g.line_width_mm or 0.254, 4),
                    "closed": closed,
                    "filled": bool(g.filled),
                })
            elif g.kind == GraphicKind.LINE:
                pts = [[round(x, 4), round(y, 4)] for x, y in g.points_mm]
                polylines.append({
                    "points_mm": pts,
                    "stroke_color": "#0000ff",
                    "fill_color": "#0000ff",
                    "width_mm": round(g.line_width_mm or 0.254, 4),
                    "closed": False,
                    "filled": False,
                })
            elif g.kind == GraphicKind.TEXT:
                pts = g.points_mm
                tx, ty = pts[0] if pts else (0, 0)
                texts.append({
                    "text": g.text,
                    "x_mm": round(tx, 4), "y_mm": round(ty, 4),
                    "size_mm": 1.5, "align": "left",
                    "rotation": g.rotation_deg or 0.0,
                    "ink": "#000080",
                })

        units.append({
            "pins": pins,
            "rectangles": rectangles,
            "circles": circles,
            "polylines": polylines,
            "texts": texts,
            "font_family": "Arial",
        })

    return {
        "units": units,
        "designator_prefix": prefix,
    }


def _parse_symbol_raw_shapes(doc):
    """回退解析: 直接从原始 EasyEDA shape 列表中提取图元。"""
    doc = doc or {}
    shapes = doc.get("shape") or []
    if isinstance(shapes, str):
        shapes = [shapes]
    pins, rectangles, circles, polylines, texts = [], [], [], [], []
    for raw in shapes:
        try:
            kind = raw.split("~", 1)[0]
            if kind == "P":
                pin = _parse_pin_preview(raw)
                if pin:
                    pins.append(pin)
            elif kind == "R":
                p = raw.split("~")
                w, h = _f(p[5]), _f(p[6])
                x, y = _f(p[1]), _f(p[2])
                filled = (p[9] if len(p) > 9 else "none") not in ("none", "", "0")
                rectangles.append({
                    "x_mm": _mm(x), "y_mm": _mm(y),
                    "w_mm": _mm(w), "h_mm": _mm(h),
                    "stroke_color": "#800000", "border_width": 1,
                    "background_fill": True,
                    "filled": True,
                    "fill_color": "#ffffb0",
                })
            elif kind == "E":
                p = raw.split("~")
                cx, cy = _f(p[1]), _f(p[2])
                rx = _f(p[3]) if len(p) > 3 else 1.0
                ry = _f(p[4]) if len(p) > 4 else rx
                circles.append({
                    "cx_mm": _mm(cx), "cy_mm": _mm(cy),
                    "rx_mm": _mm(rx), "ry_mm": _mm(ry),
                    "radius_mm": _mm(rx),
                    "stroke_color": "#800000", "fill_color": "#800000",
                    "filled": True,
                })
            elif kind in ("PL", "PG"):
                p = raw.split("~")
                pts = _parse_points(p[1] if len(p) > 1 else "")
                if pts:
                    polylines.append({
                        "points_mm": [[_mm(px), _mm(py)] for px, py in pts],
                        "stroke_color": "#0000ff", "width_mm": _mm(p[3] if len(p) > 3 and p[3] else 1),
                        "closed": kind == "PG",
                        "filled": (p[5] if len(p) > 5 else "none") not in ("none", "", "0"),
                    })
            elif kind == "PT":
                p = raw.split("~")
                pts = _path_points(p[1] if len(p) > 1 else "")
                if len(pts) >= 3:
                    polylines.append({
                        "points_mm": [[_mm(px), _mm(py)] for px, py in pts],
                        "stroke_color": "#0000ff", "width_mm": _mm(p[3] if len(p) > 3 and p[3] else 1),
                        "closed": True,
                        "filled": (p[5] if len(p) > 5 else "none") not in ("none", "", "0"),
                    })
            elif kind == "T":
                t = _parse_text_preview(raw)
                if t:
                    texts.append(t)
        except Exception:
            continue
    c_para = (doc.get("head") or {}).get("c_para") or {}
    prefix = str(c_para.get("pre", "U")).rstrip("?") or "U"
    return {
        "units": [{
            "pins": pins, "rectangles": rectangles, "circles": circles,
            "polylines": polylines, "texts": texts, "font_family": "Arial",
        }],
        "designator_prefix": prefix,
    }


def _parse_pin_preview(raw):
    segs = raw.split("^^")
    head = segs[0].split("~")
    if len(head) < 6:
        return None
    number = head[3]
    x, y = _f(head[4]), _f(head[5])
    # 子段:热端坐标 ^^ 线段路径 ^^ 名称 ^^ 编号 ^^ 点标记 ^^ 附加
    sx, sy = x, y
    if len(segs) > 2:
        p = segs[2].split("~")
        end = _path_end(p[0] if p else "", x, y)
        sx, sy = end[0], end[1]
    elif len(segs) > 1:
        xy = segs[1].replace(",", " ").split()
        if len(xy) >= 2:
            sx, sy = _f(xy[0]), _f(xy[1])

    name, name_vis = "", "0"
    if len(segs) > 3:
        ns = segs[3].split("~")
        if len(ns) >= 5:
            name_vis, name = ns[0], ns[4]
    num_vis = "0"
    if len(segs) > 4:
        nu = segs[4].split("~")
        if len(nu) >= 5:
            num_vis = nu[0]
            if nu[4]:
                number = nu[4]
    dot = False
    for extra in segs[5:]:
        path = extra.split("~")[-1] if "~" in extra else extra
        if any(c in path for c in "AaCc"):
            dot = True
    return {
        "x_mm": _mm(x), "y_mm": _mm(y),
        "start_x_mm": _mm(sx), "start_y_mm": _mm(sy),
        "number": str(number), "name": str(name),
        "export_name": str(name), "source_name": str(name),
        "number_visible": num_vis == "1", "name_visible": name_vis == "1",
        "body_visible": head[1] != "hide",
        "dot": dot, "number_margin_mm": NUMBER_MARGIN_MM,
    }


def _parse_text_preview(raw):
    p = raw.split("~")
    if len(p) < 3:
        return None
    best = None
    for tok in p[3:]:
        t = tok.strip()
        if not t or t.startswith("#") or t.startswith("M ") or t.startswith("L "):
            continue
        try:
            float(t)
            continue
        except ValueError:
            pass
        if best is None or len(t) > len(best):
            best = t
    if best is None:
        return None
    return {
        "text": best, "x_mm": _mm(p[1]), "y_mm": _mm(p[2]),
        "size_mm": 1.4, "align": "center",
        "rotation": _f(p[3]) if len(p) > 3 else 0.0,
        "ink": "#000080",
    }


# ---------------------------------------------------------------- 封装

def parse_footprint_preview(doc):
    """EasyEDA 封装文档 → preview.js 的 footprint IR + 3D 体轮廓。"""
    doc = doc or {}
    if isinstance(doc, str):
        try:
            doc = json.loads(doc)
        except Exception:
            doc = {}
    head = doc.get("head") or {}
    ox, oy = _f(head.get("x"), 0.0), _f(head.get("y"), 0.0)
    if ox == 0 and oy == 0:
        ox, oy = 4000.0, 3000.0
    c_para = head.get("c_para") or {}
    shapes = doc.get("shape") or []
    if isinstance(shapes, str):
        shapes = [shapes]
    pads, tracks, circles, regions, texts = [], [], [], [], []
    model_outline = []
    model_name = str(c_para.get("3DModel") or "")
    model_uuid = ""
    model_title = ""
    for raw in shapes:
        try:
            kind = raw.split("~", 1)[0]
            if kind == "PAD":
                pad = _parse_pad_preview(raw, ox, oy)
                if pad:
                    pads.append(pad)
            elif kind == "TRACK":
                p = raw.split("~")
                pts = _parse_points(p[4] if len(p) > 4 else "")
                if pts:
                    tracks.append({
                        "points_mm": [[_mm(x - ox), _mm(y - oy)] for x, y in pts],
                        "width_mm": _mm(p[1] or 1),
                        "layer": _LAYERS.get(str(p[2]), "mechanical_5"),
                    })
            elif kind == "CIRCLE":
                p = raw.split("~")
                circles.append({
                    "cx_mm": _mm(_f(p[1]) - ox), "cy_mm": _mm(_f(p[2]) - oy),
                    "radius_mm": _mm(p[3] or 0), "width_mm": _mm(p[4] or 1),
                    "layer": _LAYERS.get(str(p[5]), "mechanical_5"),
                    "filled": False,
                })
            elif kind == "SOLIDREGION":
                p = raw.split("~")
                layer = str(p[1]) if len(p) > 1 else ""
                if layer in _SKIP_REGION_LAYERS:
                    continue
                pts = _path_points(p[3] if len(p) > 3 else "")
                if len(pts) >= 3:
                    pts_mm = [[_mm(x - ox), _mm(y - oy)] for x, y in pts]
                    if all(abs(x) < 500 and abs(y) < 500 for x, y in pts_mm):
                        regions.append({
                            "points_mm": pts_mm,
                            "closed": True,
                            "filled": (p[4] if len(p) > 4 else "") == "solid",
                            "layer": _LAYERS.get(layer, "mechanical_5"),
                        })
            elif kind == "SVGNODE":
                try:
                    node = json.loads(raw[len("SVGNODE~"):])
                except Exception:
                    continue
                attrs = node.get("attrs") or {}
                if attrs.get("c_etype") == "outline3D":
                    model_name = model_name or str(attrs.get("title") or "")
                    model_title = str(attrs.get("title") or "")
                    model_uuid = str(attrs.get("uuid") or "")
                    model_rotation = str(attrs.get("c_rotation") or "")
                    for child in node.get("childNodes") or []:
                        pts = _parse_points((child.get("attrs") or {}).get("points", ""))
                        if len(pts) >= 3:
                            model_outline = [[_mm(x - ox), _mm(y - oy)] for x, y in pts]
        except Exception:
            continue
    return {
        "pads": pads, "tracks": tracks, "circles": circles,
        "regions": regions, "texts": texts,
        "model_name": model_name, "model_outline": model_outline,
        "model_uuid": model_uuid, "model_title": model_title,
        "model_rotation": model_rotation if "model_rotation" in locals() else "",
    }


def _parse_pad_preview(raw, ox, oy):
    p = raw.split("~")
    if len(p) < 9:
        return None
    shape = (p[1] or "RECT").upper()
    shape = {"ELLIPSE": "ELLIPSE", "OVAL": "OVAL", "RECT": "RECT",
             "ROUNDRECT": "ROUNDRECT", "OCTAGON": "OCTAGON"}.get(shape, "RECT")
    layer = str(p[6]) if len(p) > 6 else "1"
    hole_r = _f(p[9]) if len(p) > 9 else 0.0
    rotation = _f(p[11]) if len(p) > 11 else 0.0
    pad = {
        "x_mm": _mm(_f(p[2]) - ox), "y_mm": _mm(_f(p[3]) - oy),
        "width_mm": _mm(p[4]), "height_mm": _mm(p[5]),
        "shape": shape, "rotation": rotation,
        "hole_dia_mm": _mm(hole_r * 2.0),
        "copper_layers": ["top"] if layer == "1" else ["bottom"] if layer == "2" else ["all"],
        "number": str(p[8] or ""),
    }
    if shape == "RECT" and len(p) > 10 and p[10].strip():
        pts = _parse_points(p[10])
        if len(pts) >= 3:
            pad["polygon_pts_mm"] = [[_mm(x - ox), _mm(y - oy)] for x, y in pts]
    return pad


# ---------------------------------------------------------------- 3D 网格

_BODY_TOP = [0.50, 0.50, 0.50]
_BODY_SIDE = [0.16, 0.16, 0.17]
_BODY_BOTTOM = [0.10, 0.10, 0.11]
_PAD_COLOR = [0.86, 0.78, 0.22]
_DOT_TOP = [0.73, 0.73, 0.73]
_DOT_SIDE = [0.52, 0.52, 0.52]
_PAD_T = 0.04          # 焊盘厚度 mm
_DOT_R = 0.062         # 定位圆点半径 mm


def _est_height(model_name, package):
    m = re.search(r"-H([\d.]+)", model_name or "")
    if m:
        try:
            return float(m.group(1))
        except Exception:
            pass
    text = (package or "").upper()
    for key, h in (("SOIC", 1.75), ("SOP", 1.75), ("QFN", 0.75), ("DFN", 0.40),
                   ("SOT", 1.10), ("SOD", 1.10), ("TO-", 4.50),
                   ("0402", 0.35), ("0603", 0.45), ("0805", 0.50), ("1206", 0.55)):
        if key in text:
            return h
    return 0.80


def _body_outline(footprint, model_name):
    """体截面轮廓:优先 SVGNODE outline3D,否则按 L-W 尺寸/焊盘包络推得圆角矩形。"""
    outline = footprint.get("model_outline") or []
    if len(outline) >= 3:
        return outline
    half_l, half_w = None, None
    m = re.search(r"_L([\d.]+)-W([\d.]+)", model_name or "")
    if m:
        half_l, half_w = float(m.group(1)) / 2.0, float(m.group(2)) / 2.0
    if half_l is None:
        pads = footprint.get("pads") or []
        if pads:
            xs = [p["x_mm"] for p in pads]
            ys = [p["y_mm"] for p in pads]
            span_x = max(xs) - min(xs)
            span_y = max(p["height_mm"] for p in pads)
            half_l = span_x * 0.38 + 0.15
            half_w = span_y / 2.0
    if half_l is None:
        half_l, half_w = 0.5, 0.3
    # 圆角矩形(半径 = 短边 12%),2 段/角
    r = min(half_l, half_w) * 0.12
    pts = []
    corners = [(half_l - r, half_w - r, 0.0), (-(half_l - r), half_w - r, math.pi / 2),
               (-(half_l - r), -(half_w - r), math.pi), (half_l - r, -(half_w - r), math.pi * 1.5)]
    for cx, cy, a0 in corners:
        for k in range(3):
            a = a0 + (math.pi / 2) * k / 2.0
            pts.append([cx + r * math.cos(a), cy + r * math.sin(a)])
    return pts


def build_model(footprint, model_name, package=""):
    """程序化网格:机身(轮廓拉伸)+ 焊盘薄片 + 定位圆点(契约同 model-renderer.js)。"""
    outline = _body_outline(footprint, model_name)
    height = _est_height(model_name, package)
    z0, z1 = _PAD_T, _PAD_T + height
    vertices, faces = [], []

    def add(points, face_indices, color):
        base = len(vertices)
        vertices.extend(points)
        for poly in face_indices:
            faces.append({"indices": [base + i for i in poly], "color": color})

    # 机身:上盖(扇面)/下盖/侧壁
    n = len(outline)
    top_pts = [[x, y, z1] for x, y in outline] + [[0.0, 0.0, z1]]
    top_idx = [[i, (i + 1) % n, n] for i in range(n)]
    add(top_pts, top_idx, _BODY_TOP)
    bot_pts = [[x, y, z0] for x, y in outline] + [[0.0, 0.0, z0]]
    bot_idx = [[n, (i + 1) % n, i] for i in range(n)]
    add(bot_pts, bot_idx, _BODY_BOTTOM)
    side_pts = []
    side_idx = []
    for i in range(n):
        j = (i + 1) % n
        side_pts += [[outline[i][0], outline[i][1], z0], [outline[j][0], outline[j][1], z0],
                     [outline[j][0], outline[j][1], z1], [outline[i][0], outline[i][1], z1]]
        side_idx.append([4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 3])
    add(side_pts, side_idx, _BODY_SIDE)

    # 端子金属:按原版顶视图的金条分布建模 —— 沿体两短边各一条细条(跨边),
    # 外侧边两段短竖条(中缝留空)。端子只在焊盘越出体轮廓的方向上折弯。
    xs = [p[0] for p in outline]
    ys = [p[1] for p in outline]
    body_hx = (max(xs) - min(xs)) / 2.0 if xs else 0.5
    body_hy = (max(ys) - min(ys)) / 2.0 if ys else 0.3

    def add_box(x0, x1, y0, y1, t, color):
        x0, x1 = min(x0, x1), max(x0, x1)
        y0, y1 = min(y0, y1), max(y0, y1)
        if x1 - x0 <= 0 or y1 - y0 <= 0:
            return
        box = [
            [x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0],
            [x0, y0, t], [x1, y0, t], [x1, y1, t], [x0, y1, t],
        ]
        quads = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]]
        add(box, quads, color)

    for pad in footprint.get("pads") or []:
        if pad.get("kind") == "npth":
            continue
        t = _PAD_T
        cx, cy = pad["x_mm"], pad["y_mm"]
        edge_x = abs(cx) + pad["width_mm"] / 2.0 - body_hx
        edge_y = abs(cy) + pad["height_mm"] / 2.0 - body_hy
        if edge_x >= -0.01 or edge_y >= -0.01:
            # 折弯端子:长边方向的两条跨边细条 + 外侧边两段短条(中缝)
            along_x = edge_x >= edge_y          # 端子从左右折出
            sx = 1.0 if cx >= 0 else -1.0
            sy = 1.0 if cy >= 0 else -1.0
            if along_x:
                # 顶/底面细条(限制在体轮廓内,棱面折弯部分顶视不可见 → 四角断开)
                tab_h = min(0.15, pad["width_mm"] * 0.30)
                lo = max(cx - tab_h, -body_hx + 0.012) if cx < 0 else cx - tab_h
                hi = min(cx + tab_h, body_hx - 0.012) if cx > 0 else cx + tab_h
                y_in = body_hy - 0.02; y_out = body_hy + 0.035
                add_box(lo, hi, -y_out, -y_in, t, _PAD_COLOR)
                add_box(lo, hi, y_in, y_out, t, _PAD_COLOR)
                x_in = body_hx - 0.022; x_out = body_hx + 0.035
                seg = min(0.18, pad["height_mm"] * 0.32)
                gap = max(0.06, seg * 0.55)
                add_box(sx * x_in, sx * x_out, gap, gap + seg, t, _PAD_COLOR)
                add_box(sx * x_in, sx * x_out, -gap - seg, -gap, t, _PAD_COLOR)
            else:
                tab_h = min(0.15, pad["height_mm"] * 0.30)
                lo = max(cy - tab_h, -body_hy + 0.012) if cy < 0 else cy - tab_h
                hi = min(cy + tab_h, body_hy - 0.012) if cy > 0 else cy + tab_h
                x_in = body_hx - 0.02; x_out = body_hx + 0.035
                add_box(-x_out, -x_in, lo, hi, t, _PAD_COLOR)
                add_box(x_in, x_out, lo, hi, t, _PAD_COLOR)
                y_in = body_hy - 0.022; y_out = body_hy + 0.035
                seg = min(0.18, pad["width_mm"] * 0.32)
                gap = max(0.06, seg * 0.55)
                add_box(gap, gap + seg, sy * y_in, sy * y_out, t, _PAD_COLOR)
                add_box(-gap - seg, -gap, sy * y_in, sy * y_out, t, _PAD_COLOR)
        else:
            # 焊盘完全在体下方(无折弯):整块薄片
            w2, h2 = pad["width_mm"] / 2.0 + 0.012, pad["height_mm"] / 2.0 + 0.028
            add_box(cx - w2, cx + w2, cy - h2, cy + h2, t, _PAD_COLOR)
    # 定位圆点(1 脚侧、垂直居中,轻微凸起)
    pads = footprint.get("pads") or []
    if pads:
        p1 = min(pads, key=lambda p: (p["x_mm"], p["y_mm"]))
        dx = -abs(p1["x_mm"]) * 0.92 if p1["x_mm"] < 0 else abs(p1["x_mm"]) * 0.92
        seg = 14
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            ring.append([dx + _DOT_R * math.cos(a), 0.0 + _DOT_R * math.sin(a)])
        top = [[x, y, z1 + 0.02] for x, y in ring] + [[dx, 0.0, z1 + 0.02]]
        add(top, [[i, (i + 1) % seg, seg] for i in range(seg)], _DOT_TOP)
        wall = []
        for i in range(seg):
            j = (i + 1) % seg
            wall += [[ring[i][0], ring[i][1], z1], [ring[j][0], ring[j][1], z1],
                     [ring[j][0], ring[j][1], z1 + 0.02], [ring[i][0], ring[i][1], z1 + 0.02]]
        add(wall, [[4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 3] for i in range(seg)], _DOT_SIDE)
    return {"vertices": vertices, "faces": faces}


# ---------------------------------------------------------------- 汇总

def _rotate_model_vertices(vertices, c_rotation):
    if not c_rotation or not vertices:
        return vertices
    try:
        parts = [float(x.strip()) for x in c_rotation.split(",") if x.strip()]
        if len(parts) >= 3 and any(a != 0 for a in parts[:3]):
            rx, ry, rz = [math.radians(a) for a in parts[:3]]
            cx, sx = math.cos(rx), math.sin(rx)
            cy, sy = math.cos(ry), math.sin(ry)
            cz, sz = math.cos(rz), math.sin(rz)
            new_verts = []
            for v in vertices:
                x, y, z = v[0], v[1], v[2]
                y1 = y * cx - z * sx
                z1 = y * sx + z * cx
                x2 = x * cy + z1 * sy
                z2 = -x * sy + z1 * cy
                x3 = x2 * cz - y1 * sz
                y3 = x2 * sz + y1 * cz
                new_verts.append([x3, y3, z2])
            return new_verts
    except Exception:
        pass
    return vertices


def build_preview(code, symbol_doc, footprint_doc, package=""):
    """detail 响应里的 preview 字段 → iDesignPreview.set(data) 直接可用。"""
    symbol = parse_symbol_preview(symbol_doc)
    fp = parse_footprint_preview(footprint_doc)
    model_name = fp.pop("model_name", "")
    model_uuid = fp.pop("model_uuid", "")
    model_title = fp.pop("model_title", "")
    model_rotation = fp.pop("model_rotation", "")
    outline = fp.pop("model_outline", [])

    real_model = None
    try:
        from lcsc_ad_kit.upstream import fetch_3d_model
        # 1. 优先根据料号直接获取官方完整的 OBJ+MTL 模型
        if code:
            real_model = fetch_3d_model(code)

        # 2. 其次根据封装引用的 3D 模型 UUID 获取
        if (not real_model or not real_model.get("vertices")) and model_uuid:
            real_model = fetch_3d_model(model_uuid)

        if real_model and real_model.get("vertices") and model_rotation:
            real_model = dict(real_model)
            real_model["vertices"] = _rotate_model_vertices(real_model["vertices"], model_rotation)
    except Exception:
        real_model = None

    model = real_model or build_model(dict(fp, model_outline=outline), model_name, package)
    return {
        "code": code,
        "symbol": symbol,
        "footprint": fp,
        "model": model,
        "model_uuid": model_uuid,
        "model_name": model_name or model_title
    }
