"""纯 Python 实现的 Altium .SchLib / .PcbLib 合并、追加与属性增强引擎（参考 SeEx merge 架构）。"""
from __future__ import annotations

import dataclasses
import hashlib
import os
import pathlib
import re
import stat
import struct
import uuid
from typing import Any, Optional

import olefile

from ..ole import cfb

_MODEL_ID_RE = re.compile(rb"MODELID=(\{[0-9A-Fa-f\-]+\})", re.IGNORECASE)
_INLINE_MODEL_ID_RE = re.compile(rb"ID=(\{[0-9A-Fa-f\-]+\})", re.IGNORECASE)
_IDENTITY_KEYS = frozenset({
    "lcsc",
    "seex_component_id",
    "supplier part",
    "supplier part number",
    "lcsc id",
})


# ---------------------------------------------------------------------------
# 文件系统 & OLE CFB 基础读写
# ---------------------------------------------------------------------------

def _make_writable(path: pathlib.Path) -> None:
    if not path.exists():
        return
    try:
        mode = path.stat().st_mode
        if not (mode & stat.S_IWRITE):
            os.chmod(path, mode | stat.S_IWRITE)
    except Exception as exc:
        raise PermissionError(f"无法解除目标库只读属性 {path}: {exc}") from exc


def _read_cfb_tree(path: pathlib.Path) -> dict[str, Any]:
    tree: dict[str, Any] = {}
    with olefile.OleFileIO(str(path)) as ole:
        for parts in ole.listdir(streams=True, storages=False):
            data = ole.openstream(parts).read()
            cur = tree
            for folder in parts[:-1]:
                cur = cur.setdefault(folder, {})
            cur[parts[-1]] = data
    return tree


def _write_cfb_tree(path: pathlib.Path, tree: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    _make_writable(path)
    raw = cfb.write_cfb(tree)
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        tmp.write_bytes(raw)
        os.replace(tmp, path)
    except PermissionError as exc:
        tmp.unlink(missing_ok=True)
        raise PermissionError(
            f"无法写入目标库 {path.name}（可能正在被 Altium Designer 打开或锁定），请先保存/关闭该库标签页后重试"
        ) from exc
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def _ci_get(d: dict[str, Any], key: str, default: Any = None) -> Any:
    k_low = key.lower()
    for k, v in d.items():
        if k.lower() == k_low:
            return v
    return default


def _ci_stream_key(d: dict[str, Any], key: str) -> Optional[str]:
    k_low = key.lower()
    for k in d.keys():
        if k.lower() == k_low:
            return k
    return None


# ---------------------------------------------------------------------------
# Altium 二进制块流与管道参数编码/解码
# ---------------------------------------------------------------------------

def _parse_blocks(data: bytes) -> list[tuple[int, bytes]]:
    pos = 0
    total = len(data)
    blocks: list[tuple[int, bytes]] = []
    while pos + 4 <= total:
        hdr = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        flags = (hdr >> 24) & 0xFF
        length = hdr & 0x00FFFFFF
        if pos + length > total:
            raise ValueError(f"Altium 二进制块长度越界: pos={pos}, len={length}, total={total}")
        blocks.append((flags, data[pos : pos + length]))
        pos += length
    return blocks


def _build_blocks(blocks: list[tuple[int, bytes]]) -> bytes:
    parts = [
        struct.pack("<I", ((flags & 0xFF) << 24) | (len(payload) & 0x00FFFFFF)) + payload
        for flags, payload in blocks
    ]
    return b"".join(parts)


def _decode_text_bytes(raw: bytes) -> str:
    try:
        return raw.decode("cp1252")
    except Exception:
        return raw.decode("latin-1", errors="replace")


def _decode_ansi_legacy(raw: bytes) -> str:
    for enc in ("gbk", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("latin-1", errors="replace")


def _parse_param_items(payload: bytes) -> list[tuple[bytes, bytes]]:
    trimmed = payload.rstrip(b"\x00")
    items: list[tuple[bytes, bytes]] = []
    for seg in trimmed.split(b"|"):
        if not seg or b"=" not in seg:
            continue
        k, v = seg.split(b"=", 1)
        items.append((k, v))
    return items


def _build_param_payload(items: list[tuple[bytes, bytes]], leading_pipe: bool = True, trailing_nul: bool = True) -> bytes:
    body = b"|".join(k + b"=" + v for k, v in items)
    if leading_pipe and body:
        body = b"|" + body
    if trailing_nul:
        body += b"\x00"
    return body


def _param_dict(items: list[tuple[bytes, bytes]]) -> dict[str, str]:
    out: dict[str, str] = {}
    utf8_override: dict[str, str] = {}
    for k_b, v_b in items:
        k = k_b.decode("ascii", errors="ignore")
        if k.startswith("%UTF8%"):
            real_k = k[6:].lower()
            utf8_override[real_k] = v_b.decode("utf-8", errors="replace")
        else:
            out[k.lower()] = _decode_ansi_legacy(v_b)
    out.update(utf8_override)
    return out


def _encode_param_pair(key: str, value: str) -> list[tuple[bytes, bytes]]:
    key_b = key.encode("ascii", errors="ignore")
    val_str = "" if value is None else str(value)
    try:
        ansi_b = val_str.encode("cp1252")
        return [(key_b, ansi_b)]
    except UnicodeEncodeError:
        fallback_b = val_str.encode("cp1252", errors="replace")
        utf8_b = val_str.encode("utf-8")
        return [(key_b, fallback_b), (b"%UTF8%" + key_b, utf8_b)]


def _set_param(items: list[tuple[bytes, bytes]], key: str, value: str) -> list[tuple[bytes, bytes]]:
    key_low = key.lower()
    utf8_low = f"%utf8%{key_low}"
    new_pairs = _encode_param_pair(key, value)
    result: list[tuple[bytes, bytes]] = []
    inserted = False
    for k_b, v_b in items:
        cur_low = k_b.decode("ascii", errors="ignore").lower()
        if cur_low in (key_low, utf8_low):
            if not inserted:
                result.extend(new_pairs)
                inserted = True
            continue
        result.append((k_b, v_b))
    if not inserted:
        result.extend(new_pairs)
    return result


def _remove_params(items: list[tuple[bytes, bytes]], keys_lower: set[str]) -> list[tuple[bytes, bytes]]:
    res: list[tuple[bytes, bytes]] = []
    for k_b, v_b in items:
        kl = k_b.decode("ascii", errors="ignore").lower()
        bare = kl[6:] if kl.startswith("%utf8%") else kl
        if bare not in keys_lower:
            res.append((k_b, v_b))
    return res


def _pascal_short_string(raw: bytes) -> str:
    if not raw:
        return ""
    ln = raw[0]
    text_b = raw[1 : 1 + ln].rstrip(b"\x00")
    return _decode_ansi_legacy(text_b)


def _encode_pascal_short_string(text: str, nul_terminated: bool = False) -> bytes:
    try:
        encoded = text.encode("cp1252")
    except UnicodeEncodeError:
        try:
            encoded = text.encode("gbk", errors="replace")
        except Exception:
            encoded = text.encode("ascii", errors="replace")
    encoded = encoded[:255]
    out = bytes([len(encoded)]) + encoded
    if nul_terminated:
        out += b"\x00"
    return out


# ---------------------------------------------------------------------------
# OLE SectionKey 规范化与遗留键查找（参考 SeEx merge.rs）
# ---------------------------------------------------------------------------

def _section_key_from_name(name: str) -> str:
    chars = []
    for ch in name.strip():
        if len(chars) >= 31:
            break
        if ch.isascii() and (ch.isalnum() or ch in "_-."):
            chars.append(ch)
        else:
            chars.append("_")
    return "".join(chars) or "_"


def _file_section_key_from_name(name: str) -> str:
    if not name:
        return "_"
    out = []
    for ch in name[:31]:
        if ord(ch) < 32 or ch in '<>:"/\\|?*':
            out.append("_")
        else:
            out.append(ch)
    return "".join(out) or "_"


def _normalize_section_key(key: str) -> str:
    out = []
    for ch in key.strip():
        if ord(ch) < 32 or ch in '<>:"/\\|?*':
            out.append("_")
        else:
            out.append(ch.lower())
    return "".join(out)


def _collect_sections(names: list[str], preferred_keys: Optional[list[Optional[str]]] = None) -> list[str]:
    used: set[str] = set()
    sections: list[str] = []
    for idx, name in enumerate(names):
        pref = preferred_keys[idx] if preferred_keys and idx < len(preferred_keys) else None
        base = None
        if pref and len(pref) <= 31 and all(ch not in '<>:"/\\|?*' and ord(ch) >= 32 for ch in pref):
            base = pref
        else:
            base = _section_key_from_name(name)
        candidate = base
        if candidate.lower() in used:
            n = 2
            while True:
                suffix = f"_{n}"
                prefix = _section_key_from_name(name)[: max(1, 31 - len(suffix))]
                candidate = f"{prefix}{suffix}"
                if candidate.lower() not in used:
                    break
                n += 1
        used.add(candidate.lower())
        sections.append(candidate)
    return sections


def _resolve_storage_name(
    tree: dict[str, Any], name: str, explicit_key: Optional[str], required_substream: str
) -> Optional[str]:
    candidates = []
    for c in (
        explicit_key,
        _section_key_from_name(name),
        _file_section_key_from_name(name),
        name[:31].replace("/", "_"),
        name,
    ):
        if c and c not in candidates:
            candidates.append(c)

    for cand in candidates:
        sub = _ci_get(tree, cand)
        if isinstance(sub, dict) and _ci_stream_key(sub, required_substream):
            return _ci_stream_key(tree, cand)

    wanted = [_normalize_section_key(c) for c in candidates]
    for folder_name, folder_val in tree.items():
        if not isinstance(folder_val, dict):
            continue
        if not _ci_stream_key(folder_val, required_substream):
            continue
        norm = _normalize_section_key(folder_name)
        for w in wanted:
            if norm == w or (norm.startswith(w) and norm[len(w):].startswith("_")):
                return folder_name
    return None


def _normalize_lcsc_id(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    s = str(value).strip()
    if len(s) >= 2 and s[0] in ("C", "c") and s[1:].isdigit():
        return "C" + s[1:]
    return None


# ---------------------------------------------------------------------------
# SchLib 解析、增强（纯 Python 替代 enrich）、与合并
# ---------------------------------------------------------------------------

@dataclasses.dataclass
class _SchRecord:
    name: str
    raw_libref_items: list[tuple[bytes, bytes]]
    description: str
    raw_descr_items: list[tuple[bytes, bytes]]
    part_count: int
    identity: Optional[str]
    footprint_name: Optional[str]
    section_key: str
    streams: dict[str, bytes]  # original sub-stream dict (e.g. 'data'/'Data', 'PinTextData', ...)
    data_key: str              # exact key name used for data stream in streams


def _parse_schlib_fonts(header_params: list[tuple[bytes, bytes]]) -> list[dict[str, str]]:
    pdict = _param_dict(header_params)
    try:
        count = int(pdict.get("fontidcount", "1") or "1")
    except ValueError:
        count = 1
    fonts: list[dict[str, str]] = []
    font_attrs = ("size", "rotation", "italic", "underline", "bold", "strikeout", "fontname")
    for idx in range(1, count + 1):
        entry: dict[str, str] = {}
        for attr in font_attrs:
            key = f"{attr}{idx}"
            if key in pdict:
                entry[attr] = pdict[key]
        fonts.append(entry)
    return fonts


def _font_signature(entry: dict[str, str]) -> tuple[tuple[str, str], ...]:
    return tuple(sorted((k.lower(), str(v).strip().lower()) for k, v in entry.items()))


def _merge_font_tables(
    target_fonts: list[dict[str, str]], source_fonts: list[dict[str, str]]
) -> tuple[list[dict[str, str]], dict[int, int]]:
    merged = list(target_fonts)
    sig_to_id = {_font_signature(f): idx + 1 for idx, f in enumerate(merged)}
    mapping: dict[int, int] = {}
    for s_idx, s_font in enumerate(source_fonts, start=1):
        sig = _font_signature(s_font)
        if sig in sig_to_id:
            mapping[s_idx] = sig_to_id[sig]
        else:
            new_id = len(merged) + 1
            merged.append(dict(s_font))
            sig_to_id[sig] = new_id
            mapping[s_idx] = new_id
    return merged, mapping


def _apply_font_table_to_header(header_params: list[tuple[bytes, bytes]], fonts: list[dict[str, str]]) -> list[tuple[bytes, bytes]]:
    # Remove old font definitions
    remove_keys = {"fontidcount"}
    font_attrs = ("size", "rotation", "italic", "underline", "bold", "strikeout", "fontname")
    for idx in range(1, 200):
        for attr in font_attrs:
            remove_keys.add(f"{attr}{idx}")
    cleaned = _remove_params(header_params, remove_keys)

    # Build new font entries
    font_pairs: list[tuple[bytes, bytes]] = []
    font_pairs.extend(_encode_param_pair("FontIdCount", str(len(fonts))))
    attr_canonical = {
        "size": "Size",
        "rotation": "Rotation",
        "italic": "Italic",
        "underline": "Underline",
        "bold": "Bold",
        "strikeout": "StrikeOut",
        "fontname": "FontName",
    }
    for idx, f in enumerate(fonts, start=1):
        for attr in ("size", "rotation", "italic", "underline", "bold", "strikeout", "fontname"):
            if attr in f:
                font_pairs.extend(_encode_param_pair(f"{attr_canonical[attr]}{idx}", f[attr]))

    # Insert right after MinorVersion / UniqueID (or before UseMBCS / CompCount)
    out: list[tuple[bytes, bytes]] = []
    inserted = False
    for k_b, v_b in cleaned:
        k_low = k_b.decode("ascii", errors="ignore").lower()
        if not inserted and k_low in ("usembcs", "isboc", "sheetstyle", "compcount"):
            out.extend(font_pairs)
            inserted = True
        out.append((k_b, v_b))
    if not inserted:
        out.extend(font_pairs)
    return out


def _remap_schlib_component_fonts(
    streams: dict[str, bytes], data_key: str, font_map: dict[int, int]
) -> dict[str, bytes]:
    if not font_map or all(k == v for k, v in font_map.items()):
        return streams

    out = dict(streams)
    blocks = _parse_blocks(out[data_key])
    new_blocks: list[tuple[int, bytes]] = []
    for flags, payload in blocks:
        if flags == 0:
            items = _parse_param_items(payload)
            pdict = _param_dict(items)
            if "fontid" in pdict:
                try:
                    old_fid = int(pdict["fontid"])
                    new_fid = font_map.get(old_fid, old_fid)
                    if new_fid != old_fid:
                        items = _set_param(items, "FontID", str(new_fid))
                        payload = _build_param_payload(items)
                except ValueError:
                    pass
        new_blocks.append((flags, payload))
    out[data_key] = _build_blocks(new_blocks)

    ptd_key = _ci_stream_key(out, "PinTextData")
    if ptd_key:
        try:
            from ..altium_pin_fonts import remap_pin_fonts
            out[ptd_key] = remap_pin_fonts(out[ptd_key], font_map)
        except Exception:
            pass
    return out


def _read_schlib(path: pathlib.Path) -> tuple[list[_SchRecord], list[tuple[bytes, bytes]], dict[str, Any]]:
    tree = _read_cfb_tree(path)
    fh_key = _ci_stream_key(tree, "FileHeader")
    if not fh_key:
        raise ValueError(f"SchLib 缺少 FileHeader 流: {path}")
    fh_blocks = _parse_blocks(tree[fh_key])
    if not fh_blocks:
        raise ValueError(f"SchLib FileHeader 为空: {path}")
    header_items = _parse_param_items(fh_blocks[0][1])
    hdict = _param_dict(header_items)

    comp_count = int(hdict.get("compcount", "0") or "0")

    # SectionKeys map
    explicit_sections: dict[str, str] = {}
    sk_key = _ci_stream_key(tree, "SectionKeys")
    if sk_key:
        sk_blocks = _parse_blocks(tree[sk_key])
        if sk_blocks:
            sk_dict = _param_dict(_parse_param_items(sk_blocks[0][1]))
            kcnt = int(sk_dict.get("keycount", "0") or "0")
            for idx in range(kcnt):
                lr = sk_dict.get(f"libref{idx}")
                sk = sk_dict.get(f"sectionkey{idx}")
                if lr and sk:
                    explicit_sections[lr] = sk

    # Helper to gather indexed raw items from header_items
    raw_by_key: dict[str, list[tuple[bytes, bytes]]] = {}
    for k_b, v_b in header_items:
        kl = k_b.decode("ascii", errors="ignore").lower()
        bare = kl[6:] if kl.startswith("%utf8%") else kl
        raw_by_key.setdefault(bare, []).append((k_b, v_b))

    records: list[_SchRecord] = []
    for idx in range(comp_count):
        name = hdict.get(f"libref{idx}", "")
        if not name:
            continue
        descr = hdict.get(f"compdescr{idx}", "")
        try:
            part_count = int(hdict.get(f"partcount{idx}", "2") or "2")
        except ValueError:
            part_count = 2

        storage_name = _resolve_storage_name(
            tree, name, explicit_sections.get(name), "data"
        )
        if not storage_name:
            raise ValueError(f"在 {path.name} 中找不到符号 {name!r} 的存储区")
        folder = dict(tree[storage_name])
        data_key = _ci_stream_key(folder, "Data") or "data"
        blocks = _parse_blocks(folder[data_key])

        identity: Optional[str] = None
        footprint_name: Optional[str] = None
        for flags, payload in blocks:
            if flags != 0:
                continue
            pdict = _param_dict(_parse_param_items(payload))
            rec_type = pdict.get("record")
            if rec_type == "1" and not descr:
                descr = pdict.get("componentdescription", "")
            elif rec_type == "41" and identity is None:
                pname = (pdict.get("name") or "").strip().lower()
                if pname in _IDENTITY_KEYS:
                    identity = _normalize_lcsc_id(pdict.get("text"))
            elif rec_type == "45":
                if pdict.get("modeltype", "").upper() == "PCBLIB":
                    if footprint_name is None or pdict.get("iscurrent", "").upper() == "T":
                        footprint_name = pdict.get("modelname") or pdict.get("modeldatafileentity0")

        records.append(
            _SchRecord(
                name=name,
                raw_libref_items=raw_by_key.get(f"libref{idx}", []),
                description=descr,
                raw_descr_items=raw_by_key.get(f"compdescr{idx}", []),
                part_count=part_count,
                identity=identity,
                footprint_name=footprint_name,
                section_key=storage_name,
                streams=folder,
                data_key=data_key,
            )
        )

    return records, header_items, tree


def _rewrite_schlib_component_metadata(
    record: _SchRecord,
    new_libref: Optional[str] = None,
    new_footprint_name: Optional[str] = None,
    target_pcblib_path: Optional[str] = None,
    extra_props: Optional[dict[str, str]] = None,
) -> _SchRecord:
    blocks = _parse_blocks(record.streams[record.data_key])
    new_blocks: list[tuple[int, bytes]] = []
    existing_param_names: dict[str, int] = {}
    has_impl = False
    impl_list_idx = -1

    for idx, (flags, payload) in enumerate(blocks):
        if flags == 0:
            items = _parse_param_items(payload)
            pdict = _param_dict(items)
            rec_type = pdict.get("record")
            if rec_type == "1" and new_libref:
                items = _set_param(items, "LibReference", new_libref)
                items = _set_param(items, "DesignItemId", new_libref)
                payload = _build_param_payload(items)
            elif rec_type == "44":
                impl_list_idx = idx
            elif rec_type == "45" and pdict.get("modeltype", "").upper() == "PCBLIB":
                has_impl = True
                if new_footprint_name:
                    items = _set_param(items, "ModelName", new_footprint_name)
                    items = _set_param(items, "ModelDatafileEntity0", new_footprint_name)
                    if not pdict.get("modeldatafilekind0"):
                        items = _set_param(items, "ModelDatafileKind0", "PCBLib")
                if target_pcblib_path is not None:
                    items = _set_param(items, "ModelDatafileKind0", "PCBLib")
                    if target_pcblib_path:
                        items = _set_param(items, "ModelDatafile0", target_pcblib_path)
                payload = _build_param_payload(items)
            elif rec_type == "41":
                pname = (pdict.get("name") or "").strip().lower()
                if pname:
                    existing_param_names[pname] = len(new_blocks)
        new_blocks.append((flags, payload))

    # 若指定了附加参数属性 (如纯 Python enrich)
    if extra_props:
        for k, v in extra_props.items():
            k_low = k.lower()
            if k_low in existing_param_names:
                b_idx = existing_param_names[k_low]
                items = _parse_param_items(new_blocks[b_idx][1])
                items = _set_param(items, "Text", v)
                new_blocks[b_idx] = (0, _build_param_payload(items))
            else:
                param_items: list[tuple[bytes, bytes]] = []
                for pk, pv in (
                    ("RECORD", "41"),
                    ("OwnerIndex", "0"),
                    ("IndexInSheet", "-1"),
                    ("OwnerPartId", "-1"),
                    ("IsHidden", "T"),
                    ("Name", k),
                    ("Text", v),
                ):
                    param_items.extend(_encode_param_pair(pk, pv))
                new_blocks.append((0, _build_param_payload(param_items)))

    new_streams = dict(record.streams)
    new_streams[record.data_key] = _build_blocks(new_blocks)

    new_name = new_libref or record.name
    new_fp = new_footprint_name or record.footprint_name
    new_identity = record.identity
    if extra_props and "LCSC" in extra_props:
        new_identity = _normalize_lcsc_id(extra_props["LCSC"]) or new_identity

    return dataclasses.replace(
        record,
        name=new_name,
        raw_libref_items=[],
        footprint_name=new_fp,
        identity=new_identity,
        streams=new_streams,
    )


def enrich_schlib(
    sch_path: pathlib.Path,
    lib_ref: str,
    props: dict[str, str],
    target_pcb_full: str,
) -> None:
    """纯 Python 向单个 .SchLib 中的器件注入 Altium 参数属性与 PcbLib 路径。"""
    records, header_items, tree = _read_schlib(sch_path)
    updated: list[_SchRecord] = []
    for rec in records:
        if not lib_ref or rec.name.lower() == lib_ref.lower() or len(records) == 1:
            rec = _rewrite_schlib_component_metadata(
                rec,
                target_pcblib_path=target_pcb_full,
                extra_props=props,
            )
        updated.append(rec)
    _write_schlib(sch_path, updated, header_items, tree)


def _write_schlib(
    output_path: pathlib.Path,
    records: list[_SchRecord],
    base_header_items: list[tuple[bytes, bytes]],
    base_tree: dict[str, Any],
) -> None:
    if not records:
        raise ValueError("无法写入空的 SchLib 库")

    # 剥离原有目录/组件索引参数
    strip_keys = {"compcount", "weight"}
    for i in range(len(records) + 256):
        strip_keys.update((f"libref{i}", f"compdescr{i}", f"partcount{i}"))
    # Also strip any existing libref*/compdescr*/partcount* regardless of index
    cleaned_items: list[tuple[bytes, bytes]] = []
    for k_b, v_b in base_header_items:
        kl = k_b.decode("ascii", errors="ignore").lower()
        bare = kl[6:] if kl.startswith("%utf8%") else kl
        if bare in strip_keys or re.match(r"^(libref|compdescr|partcount)\d+$", bare):
            continue
        cleaned_items.append((k_b, v_b))

    total_weight = sum(len(_parse_blocks(r.streams[r.data_key])) for r in records)

    # 写 Weight 与 CompCount + 组件目录
    final_items: list[tuple[bytes, bytes]] = []
    weight_written = False
    for k_b, v_b in cleaned_items:
        kl = k_b.decode("ascii", errors="ignore").lower()
        if kl == "header":
            final_items.append((k_b, v_b))
            final_items.extend(_encode_param_pair("Weight", str(total_weight)))
            weight_written = True
        else:
            final_items.append((k_b, v_b))
    if not weight_written:
        final_items.extend(_encode_param_pair("Weight", str(total_weight)))

    final_items.extend(_encode_param_pair("CompCount", str(len(records))))
    for idx, rec in enumerate(records):
        if rec.raw_libref_items:
            for k_b, v_b in rec.raw_libref_items:
                prefix = b"%UTF8%" if k_b.lower().startswith(b"%utf8%") else b""
                final_items.append((prefix + f"LibRef{idx}".encode("ascii"), v_b))
        else:
            final_items.extend(_encode_param_pair(f"LibRef{idx}", rec.name))

        if rec.raw_descr_items:
            for k_b, v_b in rec.raw_descr_items:
                prefix = b"%UTF8%" if k_b.lower().startswith(b"%utf8%") else b""
                final_items.append((prefix + f"CompDescr{idx}".encode("ascii"), v_b))
        else:
            final_items.extend(_encode_param_pair(f"CompDescr{idx}", rec.description))

        final_items.extend(_encode_param_pair(f"PartCount{idx}", str(rec.part_count)))

    sections = _collect_sections([r.name for r in records])
    sk_pairs = [(r.name, sec) for r, sec in zip(records, sections) if sec != r.name]

    out_tree: dict[str, Any] = {}
    out_tree["FileHeader"] = _build_blocks([(0, _build_param_payload(final_items))])

    if sk_pairs:
        sk_items: list[tuple[bytes, bytes]] = []
        sk_items.extend(_encode_param_pair("KeyCount", str(len(sk_pairs))))
        for idx, (comp_name, sec_key) in enumerate(sk_pairs):
            sk_items.extend(_encode_param_pair(f"LibRef{idx}", comp_name))
            sk_items.extend(_encode_param_pair(f"SectionKey{idx}", sec_key))
        out_tree["SectionKeys"] = _build_blocks([(0, _build_param_payload(sk_items))])

    for rec, sec_key in zip(records, sections):
        out_tree[sec_key] = dict(rec.streams)

    storage_key = _ci_stream_key(base_tree, "Storage")
    if storage_key and isinstance(base_tree.get(storage_key), bytes):
        out_tree["Storage"] = base_tree[storage_key]
    else:
        st_items = _encode_param_pair("HEADER", "Icon storage")
        out_tree["Storage"] = _build_blocks([(0, _build_param_payload(st_items))])

    _write_cfb_tree(output_path, out_tree)


def _inspect_schlib_ownership(
    target_sch_path: pathlib.Path, lcsc_code: Optional[str]
) -> tuple[Optional[str], bool, set[str]]:
    """查询目标 SchLib 中同 LCSC 料号旧符号绑定的封装名、是否独占，以及被其它器件占用的封装集合。"""
    norm_id = _normalize_lcsc_id(lcsc_code)
    if not target_sch_path.is_file():
        return None, False, set()
    try:
        records, _, _ = _read_schlib(target_sch_path)
    except Exception:
        return None, False, set()

    owned_fp: Optional[str] = None
    fp_users: dict[str, set[str]] = {}
    other_used_fps: set[str] = set()
    for rec in records:
        if rec.footprint_name:
            fp_low = rec.footprint_name.strip().lower()
            user_key = rec.identity or f"__name__:{rec.name.lower()}"
            fp_users.setdefault(fp_low, set()).add(user_key)
            if not norm_id or rec.identity != norm_id:
                other_used_fps.add(fp_low)
        if norm_id and rec.identity == norm_id:
            owned_fp = rec.footprint_name

    if not owned_fp:
        return None, False, other_used_fps
    users = fp_users.get(owned_fp.strip().lower(), set())
    exclusively_owned = users.issubset({norm_id})
    return owned_fp, exclusively_owned, other_used_fps


# ---------------------------------------------------------------------------
# PcbLib 解析与合并（支持 3D ModelID、去重、无孤儿残留、保留焊盘阻焊扩展信息）
# ---------------------------------------------------------------------------

@dataclasses.dataclass
class _PcbComponent:
    name: str
    raw_name_payload: bytes
    section_key: str
    streams: dict[str, Any]
    toc_entry_bytes: Optional[bytes] = None


@dataclasses.dataclass
class _PcbModel:
    model_id: str
    entry_bytes: bytes
    stream_bytes: bytes


@dataclasses.dataclass
class _PcbLibrary:
    file_header: bytes
    lib_params_payload: bytes
    components: list[_PcbComponent]
    models: list[_PcbModel]
    extra_root: dict[str, Any]
    extra_library: dict[str, Any]
    has_toc: bool


def _extract_model_id_from_entry(entry_bytes: bytes) -> str:
    m = _INLINE_MODEL_ID_RE.search(entry_bytes)
    return m.group(1).decode("ascii", errors="ignore").upper() if m else ""


def _extract_component_model_ids(comp: _PcbComponent) -> set[str]:
    data_key = _ci_stream_key(comp.streams, "Data")
    if not data_key or not isinstance(comp.streams.get(data_key), bytes):
        return set()
    return {
        m.group(1).decode("ascii", errors="ignore").upper()
        for m in _MODEL_ID_RE.finditer(comp.streams[data_key])
    }


def _rewrite_component_pcb_name(comp: _PcbComponent, new_name: str) -> _PcbComponent:
    streams = dict(comp.streams)
    raw_pascal = _encode_pascal_short_string(new_name, nul_terminated=False)

    # 1. 重写 Data 首块（封装 Pattern 名称）
    data_key = _ci_stream_key(streams, "Data")
    if data_key and isinstance(streams[data_key], bytes):
        d = streams[data_key]
        if len(d) >= 4:
            hdr = struct.unpack_from("<I", d, 0)[0]
            first_len = hdr & 0x00FFFFFF
            if 4 + first_len <= len(d):
                new_first = struct.pack("<I", len(raw_pascal)) + raw_pascal
                streams[data_key] = new_first + d[4 + first_len :]

    # 2. 重写 Parameters 中的 PATTERN
    params_key = _ci_stream_key(streams, "Parameters")
    if params_key and isinstance(streams[params_key], bytes):
        pblocks = _parse_blocks(streams[params_key])
        if pblocks:
            items = _parse_param_items(pblocks[0][1])
            items = _set_param(items, "PATTERN", new_name)
            pblocks[0] = (pblocks[0][0], _build_param_payload(items))
            streams[params_key] = _build_blocks(pblocks)

    # 3. 更新 TOC 条目 Name=
    toc_bytes = comp.toc_entry_bytes
    if toc_bytes is not None:
        text = _decode_ansi_legacy(toc_bytes.rstrip(b"\x00"))
        if text.lower().startswith("name=") and "|" in text:
            _, rest = text.split("|", 1)
            new_toc_str = f"Name={new_name}|{rest}"
            toc_bytes = new_toc_str.encode("cp1252", errors="replace") + b"\x00"

    return dataclasses.replace(
        comp,
        name=new_name,
        raw_name_payload=raw_pascal,
        streams=streams,
        toc_entry_bytes=toc_bytes,
    )


def _rewrite_component_model_guid(comp: _PcbComponent, old_guid: str, new_guid: str) -> _PcbComponent:
    streams = dict(comp.streams)
    data_key = _ci_stream_key(streams, "Data")
    if data_key and isinstance(streams[data_key], bytes):
        old_b = old_guid.encode("ascii")
        new_b = new_guid.encode("ascii")
        data_bytes = streams[data_key]
        # 同时匹配大小写变体
        for cand in {old_b, old_b.upper(), old_b.lower()}:
            if cand in data_bytes:
                data_bytes = data_bytes.replace(cand, new_b)
        streams[data_key] = data_bytes
    return dataclasses.replace(comp, streams=streams)


def _read_pcblib(path: pathlib.Path) -> _PcbLibrary:
    tree = _read_cfb_tree(path)
    fh_key = _ci_stream_key(tree, "FileHeader")
    file_header = tree[fh_key] if fh_key else b""

    lib_key = _ci_stream_key(tree, "Library")
    if not lib_key or not isinstance(tree.get(lib_key), dict):
        raise ValueError(f"PcbLib 缺少 Library 存储区: {path}")
    lib_dir = dict(tree[lib_key])

    ld_key = _ci_stream_key(lib_dir, "Data")
    if not ld_key:
        raise ValueError(f"PcbLib 缺少 Library/Data: {path}")
    ld_bytes = lib_dir[ld_key]
    pos = 0
    first_hdr = struct.unpack_from("<I", ld_bytes, pos)[0]
    first_len = first_hdr & 0x00FFFFFF
    lib_params_payload = ld_bytes[4 : 4 + first_len]
    pos = 4 + first_len
    comp_count = struct.unpack_from("<I", ld_bytes, pos)[0]
    pos += 4

    names_and_raw: list[tuple[str, bytes]] = []
    for _ in range(comp_count):
        blen = struct.unpack_from("<I", ld_bytes, pos)[0] & 0x00FFFFFF
        pos += 4
        raw_p = ld_bytes[pos : pos + blen]
        pos += blen
        names_and_raw.append((_pascal_short_string(raw_p), raw_p))

    # 读取 TOC
    toc_map: dict[str, bytes] = {}
    toc_key = _ci_stream_key(lib_dir, "ComponentParamsTOC")
    has_toc = False
    if toc_key and isinstance(lib_dir[toc_key], dict):
        toc_data_key = _ci_stream_key(lib_dir[toc_key], "Data")
        if toc_data_key and isinstance(lib_dir[toc_key].get(toc_data_key), bytes):
            has_toc = True
            for _, tpayload in _parse_blocks(lib_dir[toc_key][toc_data_key]):
                tstr = _decode_ansi_legacy(tpayload.rstrip(b"\x00"))
                if tstr.lower().startswith("name="):
                    tname = tstr[5:].split("|", 1)[0].strip().lower()
                    if tname:
                        toc_map[tname] = tpayload

    # 读取 SectionKeys
    explicit_sections: dict[str, str] = {}
    sk_key = _ci_stream_key(tree, "SectionKeys")
    if sk_key and isinstance(tree.get(sk_key), bytes):
        sk_bytes = tree[sk_key]
        if len(sk_bytes) >= 4:
            sk_cnt = max(0, struct.unpack_from("<i", sk_bytes, 0)[0])
            sk_pos = 4
            for _ in range(sk_cnt):
                if sk_pos + 4 > len(sk_bytes):
                    break
                n_len = struct.unpack_from("<I", sk_bytes, sk_pos)[0] & 0x00FFFFFF
                sk_pos += 4
                cname = _pascal_short_string(sk_bytes[sk_pos : sk_pos + n_len])
                sk_pos += n_len
                if sk_pos + 4 > len(sk_bytes):
                    break
                k_len = struct.unpack_from("<I", sk_bytes, sk_pos)[0] & 0x00FFFFFF
                sk_pos += 4
                skey = _pascal_short_string(sk_bytes[sk_pos : sk_pos + k_len])
                sk_pos += k_len
                if cname and skey:
                    explicit_sections[cname] = skey

    components: list[_PcbComponent] = []
    used_storage_names: set[str] = set()
    for comp_name, raw_p in names_and_raw:
        storage_name = _resolve_storage_name(
            tree, comp_name, explicit_sections.get(comp_name), "Header"
        )
        if not storage_name:
            raise ValueError(f"在 {path.name} 中找不到封装 {comp_name!r} 的存储区")
        used_storage_names.add(storage_name.lower())
        comp_streams = dict(tree[storage_name])
        components.append(
            _PcbComponent(
                name=comp_name,
                raw_name_payload=raw_p,
                section_key=storage_name,
                streams=comp_streams,
                toc_entry_bytes=toc_map.get(comp_name.strip().lower()),
            )
        )

    # 读取 3D Models
    models: list[_PcbModel] = []
    models_key = _ci_stream_key(lib_dir, "Models")
    if models_key and isinstance(lib_dir.get(models_key), dict):
        m_dir = lib_dir[models_key]
        mh_key = _ci_stream_key(m_dir, "Header")
        md_key = _ci_stream_key(m_dir, "Data")
        m_count = 0
        if mh_key and len(m_dir[mh_key]) >= 4:
            m_count = max(0, struct.unpack_from("<i", m_dir[mh_key], 0)[0])
        if md_key and m_count > 0:
            md_bytes = m_dir[md_key]
            m_pos = 0
            for idx in range(m_count):
                if m_pos + 4 > len(md_bytes):
                    break
                rec_len = struct.unpack_from("<i", md_bytes, m_pos)[0]
                m_pos += 4
                if rec_len < 0 or m_pos + rec_len > len(md_bytes):
                    break
                entry_b = md_bytes[m_pos : m_pos + rec_len]
                m_pos += rec_len
                idx_key = _ci_stream_key(m_dir, str(idx))
                stream_b = m_dir[idx_key] if idx_key else b""
                models.append(
                    _PcbModel(
                        model_id=_extract_model_id_from_entry(entry_b),
                        entry_bytes=entry_b,
                        stream_bytes=stream_b,
                    )
                )

    # 收集保留的非组件系统存储区
    extra_root: dict[str, Any] = {}
    for k, v in tree.items():
        kl = k.lower()
        if kl in ("fileheader", "library", "sectionkeys"):
            continue
        if kl in used_storage_names:
            continue
        extra_root[k] = v

    extra_library: dict[str, Any] = {}
    for k, v in lib_dir.items():
        if k.lower() in ("data", "header", "models", "componentparamstoc"):
            continue
        extra_library[k] = v

    return _PcbLibrary(
        file_header=file_header,
        lib_params_payload=lib_params_payload,
        components=components,
        models=models,
        extra_root=extra_root,
        extra_library=extra_library,
        has_toc=has_toc,
    )


def _component_signature(comp: _PcbComponent, models_by_id: dict[str, _PcbModel]) -> str:
    """生成封装几何与关联 3D 模型的签名摘要，用于判断同名封装是否一致。"""
    h = hashlib.sha256()
    data_key = _ci_stream_key(comp.streams, "Data")
    if data_key and isinstance(comp.streams.get(data_key), bytes):
        # 忽略 ModelID 本身与 UniqueID 的差异? 同一次生成或不同器件可能 UniqueID 不同，
        # 这里用几何数据长度+标准化焊盘与 3D 模型 STEP sha256 哈希
        raw = comp.streams[data_key]
        # 剥离首块(Pattern名称)后的几何字节流中剔除动态 MODELID/UNIQUEID 做归一化对比
        if len(raw) >= 4:
            first_len = struct.unpack_from("<I", raw, 0)[0] & 0x00FFFFFF
            body = raw[4 + first_len :] if 4 + first_len <= len(raw) else raw
            body = _MODEL_ID_RE.sub(b"MODELID={NORM}", body)
            h.update(body)
    mids = sorted(_extract_component_model_ids(comp))
    h.update(f"|models={len(mids)}|".encode("ascii"))
    for mid in mids:
        m = models_by_id.get(mid)
        if m:
            h.update(hashlib.sha256(m.stream_bytes).digest())
    return h.hexdigest()


def _build_default_toc_entry(comp: _PcbComponent) -> bytes:
    params_key = _ci_stream_key(comp.streams, "Parameters")
    height = "0"
    desc = ""
    if params_key and isinstance(comp.streams.get(params_key), bytes):
        pblocks = _parse_blocks(comp.streams[params_key])
        if pblocks:
            pdict = _param_dict(_parse_param_items(pblocks[0][1]))
            height = pdict.get("height", "0").rstrip("mil") or "0"
            desc = pdict.get("description", "")
    text = f"Name={comp.name}|Pad Count=0|Height={height}|Description={desc}\r\n"
    return text.encode("cp1252", errors="replace") + b"\x00"


def _write_pcblib(output_path: pathlib.Path, lib: _PcbLibrary) -> None:
    sections = _collect_sections([c.name for c in lib.components])
    sk_pairs = [(c.name, sec) for c, sec in zip(lib.components, sections) if sec != c.name]

    # 更新 Library/Data 中的 FILENAME 参数
    lib_items = _parse_param_items(lib.lib_params_payload)
    try:
        fn_str = str(output_path)
    except Exception:
        fn_str = output_path.name
    lib_items = _set_param(lib_items, "FILENAME", fn_str)
    has_leading_pipe = lib.lib_params_payload.startswith(b"|")
    new_params_payload = _build_param_payload(lib_items, leading_pipe=has_leading_pipe, trailing_nul=True)

    ld_parts = [
        struct.pack("<I", len(new_params_payload)) + new_params_payload,
        struct.pack("<I", len(lib.components)),
    ]
    for c in lib.components:
        ld_parts.append(struct.pack("<I", len(c.raw_name_payload)) + c.raw_name_payload)

    lib_dir: dict[str, Any] = dict(lib.extra_library)
    lib_dir["Header"] = struct.pack("<I", 1)
    lib_dir["Data"] = b"".join(ld_parts)

    # Models
    models_dir: dict[str, Any] = {
        "Header": struct.pack("<i", len(lib.models)),
        "Data": b"".join(
            struct.pack("<i", len(m.entry_bytes)) + m.entry_bytes for m in lib.models
        ),
    }
    for idx, m in enumerate(lib.models):
        models_dir[str(idx)] = m.stream_bytes
    lib_dir["Models"] = models_dir

    if not _ci_stream_key(lib_dir, "Textures"):
        lib_dir["Textures"] = {"Header": struct.pack("<i", 0), "Data": b""}
    if not _ci_stream_key(lib_dir, "ModelsNoEmbed"):
        lib_dir["ModelsNoEmbed"] = {"Header": struct.pack("<i", 0), "Data": b""}

    if lib.has_toc:
        toc_entries = [
            c.toc_entry_bytes if c.toc_entry_bytes is not None else _build_default_toc_entry(c)
            for c in lib.components
        ]
        lib_dir["ComponentParamsTOC"] = {
            "Header": struct.pack("<I", len(lib.components)),
            "Data": _build_blocks([(0, t) for t in toc_entries]),
        }

    out_tree: dict[str, Any] = dict(lib.extra_root)
    out_tree["FileHeader"] = lib.file_header or (
        struct.pack("<i", 27) + _encode_pascal_short_string("PCB 6.0 Binary Library File")
    )
    out_tree["Library"] = lib_dir

    for comp, sec_key in zip(lib.components, sections):
        out_tree[sec_key] = dict(comp.streams)

    if sk_pairs:
        sk_parts = [struct.pack("<i", len(sk_pairs))]
        for cname, sec_key in sk_pairs:
            nb = _encode_pascal_short_string(cname, nul_terminated=False)
            kb = _encode_pascal_short_string(sec_key, nul_terminated=False)
            sk_parts.append(struct.pack("<I", len(nb)) + nb)
            sk_parts.append(struct.pack("<I", len(kb)) + kb)
        out_tree["SectionKeys"] = b"".join(sk_parts)

    _write_cfb_tree(output_path, out_tree)


def merge_pcblib(
    target_pcb_path: pathlib.Path,
    source_pcb_path: pathlib.Path,
    lcsc_code: Optional[str] = None,
    overwrite: bool = True,
    prev_owned_fp: Optional[str] = None,
    owned_exclusively: bool = False,
    other_used_fps: Optional[set[str]] = None,
) -> tuple[str, str]:
    """将 source_pcb_path 中的封装（及内嵌 3D 模型）合并到 target_pcb_path。

    返回 (final_footprint_name, action) 其中 action 为 'created'|'appended'|'updated'|'reused'。
    """
    src_lib = _read_pcblib(source_pcb_path)
    if not src_lib.components:
        raise ValueError(f"源 PcbLib 中不含封装: {source_pcb_path}")
    in_comp = src_lib.components[0]
    src_models_by_id = {m.model_id: m for m in src_lib.models if m.model_id}

    if not target_pcb_path.is_file():
        _write_pcblib(target_pcb_path, src_lib)
        return in_comp.name, "created"

    tgt_lib = _read_pcblib(target_pcb_path)
    tgt_models_by_id = {m.model_id: m for m in tgt_lib.models if m.model_id}
    by_name_idx = {c.name.strip().lower(): i for i, c in enumerate(tgt_lib.components)}
    other_fps_set = other_used_fps or set()

    base_name = in_comp.name
    replace_idx: Optional[int] = None
    action = "appended"
    final_name = base_name

    # 1. 若该 LCSC 料号在目标 SchLib 中已独占旧封装，优先原地更新替换
    if overwrite and owned_exclusively and prev_owned_fp:
        prev_idx = by_name_idx.get(prev_owned_fp.strip().lower())
        if prev_idx is not None:
            replace_idx = prev_idx
            base_idx = by_name_idx.get(base_name.strip().lower())
            if base_idx is None or base_idx == prev_idx:
                final_name = base_name
            else:
                final_name = tgt_lib.components[prev_idx].name
            action = "updated"

    # 2. 如果不是上面替换场景，检查 base_name 是否已存在于目标 PcbLib
    if replace_idx is None:
        existing_idx = by_name_idx.get(base_name.strip().lower())
        if existing_idx is not None:
            existing_comp = tgt_lib.components[existing_idx]
            if _component_signature(in_comp, src_models_by_id) == _component_signature(
                existing_comp, tgt_models_by_id
            ):
                # 几何结构及 3D 模型完全一致，直接复用已有封装
                return existing_comp.name, "reused"

            # 若该名称未被其它器件占用（且允许覆盖），可覆盖更新；否则用料号后缀消歧
            owned_by_other = base_name.strip().lower() in other_fps_set
            if overwrite and not owned_by_other:
                replace_idx = existing_idx
                final_name = base_name
                action = "updated"
            else:
                norm_code = _normalize_lcsc_id(lcsc_code) or "ALT"
                cand = f"{base_name}_{norm_code}"
                suffix_n = 2
                while cand.strip().lower() in by_name_idx:
                    cand = f"{base_name}_{norm_code}_{suffix_n}"
                    suffix_n += 1
                final_name = cand
                action = "appended"

    if final_name != in_comp.name:
        in_comp = _rewrite_component_pcb_name(in_comp, final_name)

    # 收集被保留组件仍引用的 model GUID，以及被替换组件独有的 model GUID
    removed_mids: set[str] = set()
    kept_mids: set[str] = set()
    for idx, c in enumerate(tgt_lib.components):
        mids = _extract_component_model_ids(c)
        if idx == replace_idx:
            removed_mids.update(mids)
        else:
            kept_mids.update(mids)

    orphan_mids = removed_mids - kept_mids
    kept_models: list[_PcbModel] = [
        m for m in tgt_lib.models if not m.model_id or m.model_id not in orphan_mids
    ]
    kept_models_by_id = {m.model_id: m for m in kept_models if m.model_id}

    # 合并源封装中关联的 3D 模型（含 GUID 冲突重映射）
    in_needed_mids = _extract_component_model_ids(in_comp)
    for src_m in src_lib.models:
        if in_needed_mids and src_m.model_id and src_m.model_id not in in_needed_mids:
            continue
        cur_id = src_m.model_id
        if cur_id and cur_id in kept_models_by_id:
            if hashlib.sha256(kept_models_by_id[cur_id].stream_bytes).digest() == hashlib.sha256(src_m.stream_bytes).digest():
                continue
            new_guid = "{" + str(uuid.uuid4()).upper() + "}"
            in_comp = _rewrite_component_model_guid(in_comp, cur_id, new_guid)
            new_entry = _INLINE_MODEL_ID_RE.sub(f"ID={new_guid}".encode("ascii"), src_m.entry_bytes, count=1)
            new_m = _PcbModel(model_id=new_guid.upper(), entry_bytes=new_entry, stream_bytes=src_m.stream_bytes)
            kept_models.append(new_m)
            kept_models_by_id[new_m.model_id] = new_m
        else:
            kept_models.append(src_m)
            if cur_id:
                kept_models_by_id[cur_id] = src_m

    new_components = list(tgt_lib.components)
    if replace_idx is not None:
        new_components[replace_idx] = in_comp
    else:
        new_components.append(in_comp)

    merged_lib = _PcbLibrary(
        file_header=tgt_lib.file_header,
        lib_params_payload=tgt_lib.lib_params_payload,
        components=new_components,
        models=kept_models,
        extra_root=tgt_lib.extra_root,
        extra_library=tgt_lib.extra_library,
        has_toc=tgt_lib.has_toc or src_lib.has_toc,
    )
    _write_pcblib(target_pcb_path, merged_lib)
    return final_name, action


def merge_schlib(
    target_sch_path: pathlib.Path,
    source_sch_path: pathlib.Path,
    lcsc_code: Optional[str] = None,
    overwrite: bool = True,
    merged_footprint_name: Optional[str] = None,
    target_pcblib_path: Optional[pathlib.Path] = None,
) -> tuple[str, str]:
    """将 source_sch_path 中的符号合并到 target_sch_path。

    返回 (final_libref, action) 其中 action 为 'created'|'appended'|'updated'|'skipped'。
    """
    src_records, src_header, src_tree = _read_schlib(source_sch_path)
    if not src_records:
        raise ValueError(f"源 SchLib 中不含符号: {source_sch_path}")
    in_rec = src_records[0]

    target_pcb_str = str(target_pcblib_path) if target_pcblib_path else None
    in_rec = _rewrite_schlib_component_metadata(
        in_rec,
        new_footprint_name=merged_footprint_name,
        target_pcblib_path=target_pcb_str,
    )

    if not target_sch_path.is_file():
        _write_schlib(target_sch_path, [in_rec], src_header, src_tree)
        return in_rec.name, "created"

    tgt_records, tgt_header, tgt_tree = _read_schlib(target_sch_path)

    # 合并字体表并按需重映射新入库符号的 FontID 与 PinTextData
    tgt_fonts = _parse_schlib_fonts(tgt_header)
    src_fonts = _parse_schlib_fonts(src_header)
    merged_fonts, font_map = _merge_font_tables(tgt_fonts, src_fonts)
    updated_header = _apply_font_table_to_header(tgt_header, merged_fonts)
    remapped_streams = _remap_schlib_component_fonts(in_rec.streams, in_rec.data_key, font_map)
    in_rec = dataclasses.replace(in_rec, streams=remapped_streams)

    norm_code = _normalize_lcsc_id(lcsc_code) or in_rec.identity
    replace_idx: Optional[int] = None
    action = "appended"

    # 1. 先按 LCSC 编号匹配已有条目
    if norm_code:
        for idx, rec in enumerate(tgt_records):
            if rec.identity == norm_code:
                if not overwrite:
                    return rec.name, "skipped"
                replace_idx = idx
                action = "updated"
                break

    # 2. 若按 LCSC 未匹配到，检查 LibReference 名称冲突
    used_names = {
        rec.name.strip().lower(): idx for idx, rec in enumerate(tgt_records)
    }
    final_name = in_rec.name
    if replace_idx is not None:
        # 优先保留该 LCSC 料号之前的 LibRef 名称，或更新为当前名称（只要不撞其它器件）
        conflict_idx = used_names.get(final_name.strip().lower())
        if conflict_idx is not None and conflict_idx != replace_idx:
            final_name = tgt_records[replace_idx].name
    else:
        if final_name.strip().lower() in used_names:
            existing_rec = tgt_records[used_names[final_name.strip().lower()]]
            if existing_rec.identity is None and norm_code is None and overwrite:
                replace_idx = used_names[final_name.strip().lower()]
                action = "updated"
            else:
                suffix = norm_code or "ALT"
                cand = f"{final_name}_{suffix}"
                n = 2
                while cand.strip().lower() in used_names:
                    cand = f"{final_name}_{suffix}_{n}"
                    n += 1
                final_name = cand

    if final_name != in_rec.name:
        in_rec = _rewrite_schlib_component_metadata(in_rec, new_libref=final_name)

    new_records = list(tgt_records)
    if replace_idx is not None:
        new_records[replace_idx] = in_rec
    else:
        new_records.append(in_rec)

    _write_schlib(target_sch_path, new_records, updated_header, tgt_tree)
    return final_name, action


def merge_into_target_libraries(
    sch_source: Optional[pathlib.Path],
    pcb_source: Optional[pathlib.Path],
    lcsc_code: str,
    target_sch_path: Optional[pathlib.Path] = None,
    target_pcb_path: Optional[pathlib.Path] = None,
    libpkg_paths: Optional[Any] = None,
    overwrite: bool = True,
) -> dict[str, Any]:
    """统一合并入口：支持 .LibPkg 集成库包或独立 .SchLib/.PcbLib，并自动维护 3D 与封装绑定。"""
    from . import libpkg as libpkg_mod

    if libpkg_paths is not None:
        target_sch_path = libpkg_paths.schlib
        target_pcb_path = libpkg_paths.pcblib

    prev_owned_fp: Optional[str] = None
    owned_exclusively = False
    other_used_fps: set[str] = set()
    if target_sch_path:
        prev_owned_fp, owned_exclusively, other_used_fps = _inspect_schlib_ownership(
            target_sch_path, lcsc_code
        )

    merged_fp_name: Optional[str] = None
    pcb_action: Optional[str] = None
    if pcb_source and pcb_source.is_file() and target_pcb_path:
        merged_fp_name, pcb_action = merge_pcblib(
            target_pcb_path=target_pcb_path,
            source_pcb_path=pcb_source,
            lcsc_code=lcsc_code,
            overwrite=overwrite,
            prev_owned_fp=prev_owned_fp,
            owned_exclusively=owned_exclusively,
            other_used_fps=other_used_fps,
        )

    merged_libref: Optional[str] = None
    sch_action: Optional[str] = None
    if sch_source and sch_source.is_file() and target_sch_path:
        merged_libref, sch_action = merge_schlib(
            target_sch_path=target_sch_path,
            source_sch_path=sch_source,
            lcsc_code=lcsc_code,
            overwrite=overwrite,
            merged_footprint_name=merged_fp_name,
            target_pcblib_path=target_pcb_path,
        )

    libpkg_written = False
    if libpkg_paths is not None:
        if libpkg_paths.create and target_sch_path and target_sch_path.is_file() and target_pcb_path and target_pcb_path.is_file():
            libpkg_mod.write_package(libpkg_paths)
            libpkg_written = True

    return {
        "ok": True,
        "libref": merged_libref,
        "footprint": merged_fp_name,
        "schlib": str(target_sch_path) if target_sch_path else "",
        "pcblib": str(target_pcb_path) if target_pcb_path else "",
        "libpkg": str(libpkg_paths.package) if libpkg_paths is not None else "",
        "libpkg_created": libpkg_written,
        "sch_action": sch_action,
        "pcb_action": pcb_action,
    }
