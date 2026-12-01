"""Altium 集成库包 (.LibPkg) 路径解析与创建工具（参考 SeEx libpkg 实现）。"""
from __future__ import annotations

import dataclasses
import os
import pathlib
import random
import re
import string
import time
from typing import Optional

DEFAULT_PACKAGE_NAME = "立创器件库"
PACKAGE_SCHLIB = "SCH.SchLib"
PACKAGE_PCBLIB = "PCB.PcbLib"

_DOCUMENT_KEYS = (
    "AnnotationEnabled=1\r\n"
    "AnnotateStartValue=1\r\n"
    "AnnotationIndexControlEnabled=0\r\n"
    "AnnotateSuffix=\r\n"
    "AnnotateScope=All\r\n"
    "AnnotateOrder=-1\r\n"
    "DoLibraryUpdate=1\r\n"
    "DoDatabaseUpdate=1\r\n"
    "ClassGenCCAutoEnabled=1\r\n"
    "ClassGenCCAutoRoomEnabled=1\r\n"
    "ClassGenNCAutoScope=None\r\n"
    "DItemRevisionGUID=\r\n"
    "GenerateClassCluster=0\r\n"
    "DocumentUniqueId="
)


@dataclasses.dataclass
class LibPkgPaths:
    package: pathlib.Path
    schlib: pathlib.Path
    pcblib: pathlib.Path
    create: bool = False

    @property
    def directory(self) -> pathlib.Path:
        return self.package.parent


def _sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]', "-", str(name or "")).strip(" .")
    return cleaned or DEFAULT_PACKAGE_NAME


def package_stem(name: str) -> str:
    trimmed = str(name or "").strip()
    if trimmed.lower().endswith(".libpkg"):
        trimmed = trimmed[:-7].strip()
    if not trimmed:
        return DEFAULT_PACKAGE_NAME
    return _sanitize_filename(trimmed)


def _read_package_text(path: pathlib.Path) -> str:
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        raw = raw[3:]
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("gbk", errors="replace")


def _extract_document_paths(text: str) -> list[str]:
    docs: list[str] = []
    for line in text.splitlines():
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        if key.strip().lower() == "documentpath":
            v = val.strip()
            if v:
                docs.append(v)
    return docs


def _pick_document(
    documents: list[str], directory: pathlib.Path, extension: str, preferred: str
) -> Optional[pathlib.Path]:
    ext_lower = "." + extension.lower().lstrip(".")
    candidates: list[pathlib.Path] = []
    for doc in documents:
        rel = doc.replace("\\", "/")
        if rel.lower().endswith(ext_lower):
            candidates.append((directory / rel).resolve())
    for c in candidates:
        if c.name.lower() == preferred.lower():
            return c
    return candidates[0] if candidates else None


def resolve_existing(package_path: pathlib.Path) -> LibPkgPaths:
    if not package_path.is_file():
        raise FileNotFoundError(f"指定的 .LibPkg 文件不存在: {package_path}")
    text = _read_package_text(package_path)
    directory = package_path.parent
    docs = _extract_document_paths(text)

    schlib = _pick_document(docs, directory, "schlib", PACKAGE_SCHLIB)
    pcblib = _pick_document(docs, directory, "pcblib", PACKAGE_PCBLIB)

    if schlib is None and pcblib is None:
        raise ValueError(
            f"集成库包 {package_path.name} 中未关联任何 .SchLib 或 .PcbLib 文档"
        )
    if schlib is None:
        schlib = directory / PACKAGE_SCHLIB
    if pcblib is None:
        pcblib = directory / PACKAGE_PCBLIB

    return LibPkgPaths(
        package=package_path,
        schlib=schlib,
        pcblib=pcblib,
        create=False,
    )


def resolve(directory: str, name: str, existing: str = "") -> LibPkgPaths:
    existing = str(existing or "").strip()
    if existing:
        pkg = pathlib.Path(existing)
        return resolve_existing(pkg)

    dir_str = str(directory or "").strip()
    if not dir_str:
        raise ValueError("请先在「设置 -> 保存位置」中指定目标器件库目录或已有 .LibPkg 文件")
    dir_path = pathlib.Path(dir_str)
    stem = package_stem(name)
    pkg_path = dir_path / f"{stem}.LibPkg"
    if pkg_path.is_file():
        return resolve_existing(pkg_path)

    return LibPkgPaths(
        package=pkg_path,
        schlib=dir_path / PACKAGE_SCHLIB,
        pcblib=dir_path / PACKAGE_PCBLIB,
        create=True,
    )


def _doc_uid() -> str:
    rng = random.Random(time.time_ns())
    return "".join(rng.choice(string.ascii_uppercase) for _ in range(8))


def write_package(paths: LibPkgPaths) -> None:
    if not paths.create:
        return
    paths.package.parent.mkdir(parents=True, exist_ok=True)
    sch_name = paths.schlib.name
    pcb_name = paths.pcblib.name
    text = (
        "[Design]\r\n"
        "Version=1.0\r\n"
        "HierarchyMode=0\r\n\r\n"
        f"[Document1]\r\nDocumentPath={sch_name}\r\n{_DOCUMENT_KEYS}{_doc_uid()}\r\n\r\n"
        f"[Document2]\r\nDocumentPath={pcb_name}\r\n{_DOCUMENT_KEYS}{_doc_uid()}\r\n"
    )
    paths.package.write_bytes(b"\xef\xbb\xbf" + text.encode("utf-8"))
