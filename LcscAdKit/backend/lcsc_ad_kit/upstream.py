"""立创商城/嘉立创 EDA 公开接口上游数据源。

端点与原版 lcsc_client/public_catalog 同源(经二进制字符串实证):
- 搜索  https://pro.lceda.cn/api/eda/product/search
- 元件  https://easyeda.com/api/products/{code}/components
- 详情  https://wmsc.lcsc.com/ftps/wm/product/detail
- 规格书 https://item.szlcsc.com  + pdfFileUrl / wmsc pdfUrl
全部为公开只读接口;失败抛 UpstreamError,由 catalog 兜底本地目录。
"""
import json
import os
import re
import urllib.parse
import urllib.request

SEARCH_URL = "https://pro.lceda.cn/api/eda/product/search"
COMPONENTS_URL = "https://easyeda.com/api/products/{code}/components?version=6.5.22"
DETAIL_URL = "https://wmsc.lcsc.com/ftps/wm/product/detail?productCode={code}"
MODEL_3D_URL = "https://modules.lceda.cn/3dmodel/{uuid}"
DATASHEET_PREFIX = "https://item.szlcsc.com"

_HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                   "AppleWebKit/537.36 Chrome/120 Safari/537.36"),
    "Accept": "application/json, text/plain, */*",
    "Referer": "https://pro.lceda.cn/",
}

_MODEL_CACHE = {}


def parse_mtl(mtl_text):
    materials = {}
    current_mat = None
    default_color = [0.75, 0.75, 0.75]
    if not mtl_text:
        return materials
    for line in mtl_text.splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        parts = line.split()
        tag = parts[0]
        if tag == 'newmtl' and len(parts) >= 2:
            current_mat = parts[1]
            materials[current_mat] = list(default_color)
        elif tag in ('Kd', 'Ka') and current_mat and len(parts) >= 4:
            try:
                if tag == 'Kd' or materials.get(current_mat) == default_color:
                    materials[current_mat] = [float(parts[1]), float(parts[2]), float(parts[3])]
            except Exception:
                pass
    return materials


def parse_obj(obj_content, mtl_content=None):
    materials = parse_mtl(mtl_content)
    vertices = []
    faces = []
    current_mat = None
    default_color = [0.75, 0.75, 0.75]

    for line in (obj_content or "").splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        parts = line.split()
        tag = parts[0]
        if tag == 'v' and len(parts) >= 4:
            try:
                vertices.append([float(parts[1]), float(parts[2]), float(parts[3])])
            except Exception:
                pass
        elif tag == 'newmtl' and len(parts) >= 2:
            current_mat = parts[1]
            if current_mat not in materials:
                materials[current_mat] = list(default_color)
        elif tag in ('Kd', 'Ka') and current_mat and len(parts) >= 4:
            try:
                if tag == 'Kd' or materials.get(current_mat) == default_color:
                    materials[current_mat] = [float(parts[1]), float(parts[2]), float(parts[3])]
            except Exception:
                pass
        elif tag == 'usemtl' and len(parts) >= 2:
            current_mat = parts[1]
        elif tag == 'f' and len(parts) >= 4:
            color = materials.get(current_mat, default_color)
            try:
                indices = [int(p.split('/')[0]) - 1 for p in parts[1:]]
                for i in range(1, len(indices) - 1):
                    faces.append({'indices': [indices[0], indices[i], indices[i + 1]], 'color': color})
            except Exception:
                pass

    return {'vertices': vertices, 'faces': faces}


def resolve_3d_uuid(uuid):
    """如果 uuid 是器件 seed uuid，解析出真实的 3D OBJ model_uuid。"""
    if not uuid:
        return ""
    try:
        comp_url = f"https://pro.lceda.cn/api/components/{uuid}?uuid={uuid}"
        comp_data = _get_json(comp_url)
        if comp_data and comp_data.get("code") == 0:
            res = comp_data.get("result") or {}
            m_uuid = res.get("3d_model_uuid")
            if m_uuid:
                return m_uuid
            ds = res.get("dataStr")
            if isinstance(ds, str):
                try:
                    ds = json.loads(ds)
                except Exception:
                    ds = {}
            if isinstance(ds, dict) and ds.get("model"):
                return ds.get("model")
    except Exception:
        pass
    return uuid


def fetch_3d_model(uuid, cache_dir=None):
    if not uuid:
        return None
    if uuid in _MODEL_CACHE:
        return _MODEL_CACHE[uuid]

    if not cache_dir:
        cache_dir = os.path.join(os.environ.get("LOCALAPPDATA", r"C:\ProgramData"), "LcscAdKit", "cache", "models")
    cache_path = os.path.join(cache_dir, f"{uuid}.json")
    try:
        os.makedirs(cache_dir, exist_ok=True)
        if os.path.exists(cache_path):
            with open(cache_path, "r", encoding="utf-8") as f:
                model = json.load(f)
                if model and model.get("vertices"):
                    _MODEL_CACHE[uuid] = model
                    return model
    except Exception:
        pass

    model = None
    try:
        from lcsc_ecad_tools.sources.lcsc_client import LcscClient, ModelTarget
        client = LcscClient()
        if re.match(r"^C\d+$", str(uuid), re.I):
            bundle = client.fetch_obj_preview(uuid)
            if bundle and bundle.obj:
                model = parse_obj(bundle.obj, bundle.mtl)
        else:
            t = ModelTarget(uuid=uuid, path="")
            bundle = client.fetch_obj_preview_for_target(t)
            if bundle and bundle.obj:
                model = parse_obj(bundle.obj, bundle.mtl)
    except Exception:
        pass

    if not model or not model.get("vertices"):
        resolved_uuid = resolve_3d_uuid(uuid)
        if resolved_uuid and resolved_uuid != uuid:
            try:
                from lcsc_ecad_tools.sources.lcsc_client import LcscClient, ModelTarget
                client = LcscClient()
                t = ModelTarget(uuid=resolved_uuid, path="")
                bundle = client.fetch_obj_preview_for_target(t)
                if bundle and bundle.obj:
                    model = parse_obj(bundle.obj, bundle.mtl)
            except Exception:
                pass

    if model and model.get("vertices"):
        _MODEL_CACHE[uuid] = model
        try:
            with open(cache_path, "w", encoding="utf-8") as f:
                json.dump(model, f)
        except Exception:
            pass
        return model
    return None


class UpstreamError(Exception):
    pass


def _get_json(url, timeout=12):
    req = urllib.request.Request(url, headers=_HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as ex:
        raise UpstreamError("%s: %s" % (type(ex).__name__, str(ex)[:120]))


def _price_at(price_list, quantity):
    """阶梯价按采购数量取档;搜索键为 price,详情键为 productPrice。"""
    try:
        qty = float(quantity or 0)
    except Exception:
        qty = 0.0
    chosen = None
    fallback = None
    for e in (price_list or []):
        if not isinstance(e, dict):
            continue
        try:
            p = float(e.get("price", e.get("productPrice")))
        except Exception:
            continue
        if fallback is None:
            fallback = p
        try:
            if qty >= float(e.get("startNumber", e.get("ladder", 0))):
                chosen = p
        except Exception:
            pass
    return chosen if chosen is not None else (fallback or 0.0)


def search_items(query, quantity=30):
    """关键词/料号搜索 → {items,total}。"""
    try:
        limit = max(1, min(int(quantity or 30), 50))
    except Exception:
        limit = 30
    qs = urllib.parse.urlencode({
        "keyword": query or "", "pageSize": limit, "pageNumber": 1})
    data = _get_json(SEARCH_URL + "?" + qs)
    result = data.get("result") or {}
    items = []
    for p in result.get("productList") or []:
        items.append({
            "code": p.get("code", ""),
            "mpn": p.get("model", ""),
            "manufacturer": p.get("brandName", ""),
            "package": p.get("standard", ""),
            "stock": p.get("stockNumber") or 0,
            "price": _price_at(p.get("priceList") or [], quantity),
            "name": p.get("name", ""),
            "source": "lcsc",
        })
    return {
        "items": items,
        "total": result.get("total") or len(items),
        "source": {"message": "嘉立创 EDA · 国内物料数据"}
    }


def _symbol_to_dict(symbol):
    """SymbolIR → 前端/导出器共用的 dict 结构。"""
    units = []
    for u in symbol.units:
        units.append({
            "pins": [p.__dict__ for p in u.pins],
            "rectangles": [r.__dict__ for r in u.rectangles],
            "polylines": u.polylines,
            "texts": [t.__dict__ for t in u.texts],
        })
    return {
        "designator_prefix": symbol.designator_prefix,
        "units": units,
    }


_DETAIL_CACHE = {}


def detail_part(code):
    """料号详情:商品信息(wmsc)+ 符号/封装(EasyEDA)→ 与本地目录同构的 part dict。"""
    code = (code or "").strip()
    if code.upper() in _DETAIL_CACHE:
        return dict(_DETAIL_CACHE[code.upper()])

    wms = _get_json(DETAIL_URL.format(code=urllib.parse.quote(code)))
    res = wms.get("result") or {}
    if not res:
        raise UpstreamError("商品不存在: " + code)

    comp = _get_json(COMPONENTS_URL.format(code=urllib.parse.quote(code)))
    cres = comp.get("result") or {}
    data_str = cres.get("dataStr") or {}
    if isinstance(data_str, str):
        try:
            data_str = json.loads(data_str)
        except Exception:
            data_str = {}

    price = _price_at(res.get("productPriceList") or [], 1)

    pdf = res.get("pdfUrl") or ""
    if not pdf and cres.get("pdfFileUrl"):
        pdf = DATASHEET_PREFIX + cres["pdfFileUrl"]

    mpn = res.get("productModel", "")
    raw_fp_data = (cres.get("packageDetail") or {}).get("dataStr") if isinstance(cres.get("packageDetail"), dict) else cres.get("packageDetail")
    try:
        from lcsc_ecad_tools.preview_ir import build_preview
        preview = build_preview(code, data_str,
                                raw_fp_data,
                                res.get("encapStandard", ""))
    except Exception as ex:
        preview = {"code": code, "error": "%s: %s" % (type(ex).__name__, str(ex)[:160])}

    # 确保 3D 模型在所有料号上均完整呈现真实的 OBJ+MTL 多材质模型
    real_m = fetch_3d_model(code)
    if (not real_m or not real_m.get("vertices")) and preview.get("model_uuid"):
        real_m = fetch_3d_model(preview.get("model_uuid"))
    if real_m and real_m.get("vertices"):
        preview["model"] = real_m

    # 提取品牌、主参数、容差与标称值
    brand_en = res.get("brandNameEn") or ""
    brand_cn = res.get("brandNameCn") or ""
    if brand_en and brand_cn:
        manufacturer = f"{brand_en}({brand_cn})"
    else:
        manufacturer = brand_en or brand_cn

    char = ""
    for p in res.get("paramVOList") or []:
        if p.get("paramName") in ("工作电压", "额定电压", "耐压", "电压 - 额定"):
            char = p.get("paramValue") or ""
            break
    if not char:
        for p in res.get("paramVOList") or []:
            if p.get("isMain"):
                char = p.get("paramValue") or ""
                break
    if not char:
        char = res.get("productIntroEn", "") or res.get("productNameEn", "") or res.get("productName", "")

    tol = res.get("toleranceShowValue") or ""
    val = res.get("resistanceShowValue") or ""
    for p in res.get("paramVOList") or []:
        pname = p.get("paramName", "")
        if not tol and pname in ("精度", "公差", "容差"):
            tol = p.get("paramValue") or ""
        if not val and pname in ("阻值", "容值", "感值", "标称值"):
            val = p.get("paramValue") or ""

    part = {
        "preview": preview,
        "model": preview.get("model"),
        "code": code,
        "mpn": mpn,
        "manufacturer": manufacturer,
        "package": res.get("encapStandard", ""),
        "stock": res.get("stockNumber") or 0,
        "price": price,
        "libref": mpn or code,
        "footprint": res.get("encapStandard", ""),
        "symbol": preview.get("symbol") or {},
        "footprint_data": preview.get("footprint") or {},
        "raw_symbol": data_str,
        "raw_footprint": raw_fp_data,
        "datasheet": pdf,
        "datasheet_url": pdf,
        "characteristic": char,
        "description": res.get("productIntroEn", "") or res.get("productNameEn", ""),
        "value": val,
        "tolerance": tol,
        "raw_res": res,
        "source": "lcsc",
        "warnings": [],
    }
    _DETAIL_CACHE[code.upper()] = part
    return part
