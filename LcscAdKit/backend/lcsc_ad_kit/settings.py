"""设置存储:settings.json(线程安全,自动持久化,对齐原版 profiles 体系)。"""
import json
import os
import threading

_DEFAULT_PROFILE = {
    "merge_libraries": False,
    "merge_mode": "libpkg",
    "merge_libpkg_dir": "",
    "merge_libpkg_name": "立创器件库",
    "merge_libpkg_existing": "",
    "merge_overwrite": True,
    "symbol_library": "",
    "footprint_library": "",
    "remove_lcsc_logo": False,
    "symbol_style": "reference",
    "symbol_text_color": "#000080",
    "symbol_body_color": "default",
    "symbol_fill_color": "#ffffb0",
    "footprint_annotations": False,
    "model_layer_m15": False,
    "origin_pad_m7": False,
    "symbol_locator_style": "solid",
    "resistor_symbol_style": "zigzag",
    "symbol_fill_enabled": True,
    "altium_root": r"E:\Program Files\Altium\AD24",
    "footprint_dir": r"E:\iDesign AD",
    "symbol_dir": r"E:\iDesign AD",
    "model_dir": r"E:\iDesign AD\3D",
    "auto_bind_3d": False,
}

_DEFAULT_SETTINGS = {
    "profiles": {
        "24.8.2.39": dict(_DEFAULT_PROFILE),
    },
    "directory_drafts": {},
    "last_directory": {"24.8.2.39": r"E:\iDesign AD\3D"},
    "footprint_preview_mode": "ad",
    "ui_theme": "auto",
    "auto_open_plugin": False,
}


def _load_existing_idesign_settings():
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        p = os.path.join(local_app_data, "iDesign AD", "settings.json")
        if os.path.isfile(p):
            try:
                with open(p, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
    return None


class Settings:
    def __init__(self, data_dir, version="24.8.2.39"):
        self.path = os.path.join(data_dir, "settings.json")
        self.version = version or "24.8.2.39"
        self._lock = threading.RLock()
        
        # 基础默认值
        self._data = json.loads(json.dumps(_DEFAULT_SETTINGS))
        
        # 优先复用本机已有的 iDesign AD 配置
        existing = _load_existing_idesign_settings()
        if existing and isinstance(existing, dict):
            if "profiles" in existing:
                self._data["profiles"].update(existing["profiles"])
            for k in ("footprint_preview_mode", "ui_theme", "auto_open_plugin", "last_directory"):
                if k in existing:
                    self._data[k] = existing[k]
        
        # 读取本地已有配置
        try:
            if os.path.exists(self.path):
                with open(self.path, "r", encoding="utf-8") as f:
                    saved = json.load(f)
                    if isinstance(saved, dict):
                        if "profiles" in saved:
                            self._data["profiles"].update(saved["profiles"])
                        for k, v in saved.items():
                            if k != "profiles":
                                self._data[k] = v
        except Exception:
            pass

    def get_profile(self, ver=None):
        ver = ver or self.version
        with self._lock:
            profiles = self._data.setdefault("profiles", {})
            if ver not in profiles:
                # 拷贝任意已有 profile 或默认 profile
                base = next(iter(profiles.values()), _DEFAULT_PROFILE)
                profiles[ver] = dict(base)
            return dict(profiles[ver])

    def profile(self, ver=None):
        return self.get_profile(ver)

    def all(self):
        with self._lock:
            out = json.loads(json.dumps(self._data))
            # 确保当前版本的 profile 包含所有默认键，并覆盖平铺到根节点
            cur_profile = self._data.get("profiles", {}).get(self.version)
            if not cur_profile and self._data.get("profiles"):
                cur_profile = next(iter(self._data["profiles"].values()))
            if cur_profile:
                merged_prof = dict(_DEFAULT_PROFILE)
                merged_prof.update(cur_profile)
                # 兼容旧配置：如果曾设置过单独 .SchLib/.PcbLib 且未设置过 merge_mode，则默认保留 files 模式
                if "merge_mode" not in cur_profile and (cur_profile.get("symbol_library") or cur_profile.get("footprint_library")):
                    merged_prof["merge_mode"] = "files"
                out.setdefault("profiles", {})[self.version] = merged_prof
                for k, v in merged_prof.items():
                    if k not in ("footprint_preview_mode", "ui_theme", "auto_open_plugin", "last_directory", "directory_drafts", "profiles"):
                        out[k] = v
            return out

    def update(self, patch):
        with self._lock:
            patch = patch or {}
            cur_ver = self.version
            profiles = self._data.setdefault("profiles", {})
            profile = profiles.setdefault(cur_ver, dict(_DEFAULT_PROFILE))

            # 区分全局字段与 profile 字段
            for k, v in patch.items():
                if k == "profiles" and isinstance(v, dict):
                    for pk, pv in v.items():
                        if isinstance(pv, dict):
                            dst = profiles.setdefault(pk, dict(_DEFAULT_PROFILE))
                            dst.update(pv)
                            if pk == cur_ver:
                                for sub_k, sub_v in pv.items():
                                    self._data[sub_k] = sub_v
                        else:
                            profiles[pk] = pv
                elif k in ("footprint_preview_mode", "ui_theme", "auto_open_plugin", "last_directory", "directory_drafts"):
                    self._data[k] = v
                else:
                    # 写入当前 profile 与根字段
                    profile[k] = v
                    self._data[k] = v

            try:
                os.makedirs(os.path.dirname(self.path), exist_ok=True)
                tmp = self.path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(self._data, f, ensure_ascii=False, indent=2)
                os.replace(tmp, self.path)
            except Exception:
                pass

            return self.all()
