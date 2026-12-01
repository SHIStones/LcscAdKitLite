#!/usr/bin/env python3
"""部署 LcscAdKit 到 Altium Designer 扩展目录(含登记写入,带备份/原子替换)。

用法:python tools/deploy_to_ad.py [--uid {E787FD0D-...}]
"""
import argparse
import datetime
import glob
import os
import shutil
import subprocess
import sys
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROGRAMDATA = os.environ.get("PROGRAMDATA", r"C:\ProgramData")
DEFAULT_UID = "{E787FD0D-36D8-4F2E-8CB4-B094E4B03B65}"


def ole_date(dt):
    return str((dt - datetime.datetime(1899, 12, 30)).total_seconds() / 86400.0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--uid", default=DEFAULT_UID)
    args = ap.parse_args()

    ext_root = os.path.join(PROGRAMDATA, "Altium", "Altium Designer " + args.uid, "Extensions")
    ext_dir = os.path.join(ext_root, "LcscAdKit")
    registry = os.path.join(ext_root, "ExtensionsRegistry.xml")
    if not os.path.isfile(registry):
        sys.exit("未找到 ExtensionsRegistry.xml:" + registry)

    # 0. AD 运行检查(只提示,不中止)
    out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq X2.EXE"],
                         capture_output=True, text=True).stdout
    if "X2.EXE" in out.upper():
        print("[WARN] X2.EXE 正在运行;文件可覆盖但建议随后重启 AD")

    def safe_copy(src, dst_dir):
        base = os.path.basename(src)
        target = os.path.join(dst_dir, base)
        old = target + ".old"
        try:
            shutil.copy2(src, target)
        except PermissionError:
            try:
                if os.path.exists(old):
                    try: os.remove(old)
                    except Exception: pass
                os.rename(target, old)
                shutil.copy2(src, target)
            except Exception as ex:
                print(f"[WARN] Failed to replace {base}: {ex}")

    def safe_copy_tree(src_root, dst_root):
        for root, dirs, files in os.walk(src_root):
            rel = os.path.relpath(root, src_root)
            target_dir = os.path.join(dst_root, rel) if rel != "." else dst_root
            os.makedirs(target_dir, exist_ok=True)
            for f in files:
                src_file = os.path.join(root, f)
                dst_file = os.path.join(target_dir, f)
                if os.path.exists(dst_file):
                    try:
                        if os.path.getsize(src_file) == os.path.getsize(dst_file):
                            if f.endswith(".pyd"):
                                continue
                    except Exception:
                        pass
                safe_copy(src_file, target_dir)

    # 终止可能占有文件的旧 LcscAdKit 后端进程
    try:
        subprocess.run(["powershell", "-Command", "Get-Process | Where-Object { $_.Path -match 'LcscAdKit' } | Stop-Process -Force"], capture_output=True)
    except Exception:
        pass

    # 1. 落盘扩展文件
    os.makedirs(ext_dir, exist_ok=True)
    safe_copy(os.path.join(ROOT, "build", "LcscAdPlugin.dll"), ext_dir)
    safe_copy(os.path.join(ROOT, "build", "iDesignADBackend.exe"), ext_dir)
    for f in ("LcscAdKit.ins", "LcscAdKit.rcs"):
        shutil.copy2(os.path.join(ROOT, "deploy", f), ext_dir)
    for name in ("backend", "web", "runtime"):
        src = os.path.join(ROOT, name)
        if os.path.isdir(src):
            dst = os.path.join(ext_dir, name)
            safe_copy_tree(src, dst)
    scripts = os.path.join(ext_dir, "Scripts")
    os.makedirs(scripts, exist_ok=True)
    for pas in glob.glob(os.path.join(ROOT, "deploy", "Scripts", "*.pas")):
        shutil.copy2(pas, scripts)
    print("[OK] 文件已部署 ->", ext_dir)

    # 2. 登记写入(备份 + 原子替换)
    with open(registry, "rb") as f:
        raw = f.read()
    bom = raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8-sig")

    backup_dir = os.path.join(os.environ["LOCALAPPDATA"], "LcscAdKit", "registry-backups")
    os.makedirs(backup_dir, exist_ok=True)
    import hashlib
    digest = hashlib.sha256(raw).hexdigest()[:16].upper()
    backup = os.path.join(backup_dir, "%s-%s.xml" % (args.uid, digest))
    if not os.path.exists(backup):
        with open(backup, "wb") as f:
            f.write(raw)
        print("[OK] 登记备份 ->", backup)

    item = """  <Item HRID="LcscAdKit" Guid="{guid}">
    <Path>{path}</Path>
    <Status>0</Status>
    <VaultGuid></VaultGuid>
    <CreatedBy>LcscAdKit</CreatedBy>
    <CategoryGuid>B961F669-1755-4BD0-8C77-53C8BDA2AA50</CategoryGuid>
    <CategoryName></CategoryName>
    <ReadMe></ReadMe>
    <Help></Help>
    <Requirements></Requirements>
    <Title>LcscAdKit</Title>
    <ShortDescription>LCSC component catalog for Altium Designer</ShortDescription>
    <LongDescription></LongDescription>
    <SmallImage></SmallImage>
    <LargeImage></LargeImage>
    <Version>0.1.0.0</Version>
    <VersionGuid>{vguid}</VersionGuid>
    <ReleasedDate>0</ReleasedDate>
    <ReleaseNotes>Original interoperability scaffold</ReleaseNotes>
    <DateInstalled>{date}</DateInstalled>
    <PlatformVersions>
      <DXP BuildNumber="0.0.0.0"/>
      <EDP BuildNumber="0.0.0.0"/>
      <MaxDXP BuildNumber="0.0.0.0"/>
      <MaxEDP BuildNumber="0.0.0.0"/>
    </PlatformVersions>
  </Item>
""".format(
        guid=str(uuid.uuid4()).upper(),
        path=ext_dir,
        vguid=str(uuid.uuid4()).upper(),
        date=ole_date(datetime.datetime.now()),
    )

    if 'HRID="LcscAdKit"' in text:
        import re
        # lambda 替换:替换文本含 Windows 路径反斜杠,不能走 re 的转义处理
        text = re.sub(r'  <Item HRID="LcscAdKit".*?</Item>\n', lambda m: item, text, flags=re.S)
        print("[OK] 登记已更新")
    else:
        text = text.replace("</Extensions>", item + "</Extensions>")
        print("[OK] 登记已写入")

    tmp = registry + ".tmp"
    with open(tmp, "wb") as f:
        f.write(b"\xef\xbb\xbf" if bom else b"")
        f.write(text.encode("utf-8"))
    os.replace(tmp, registry)

    # 3. 设置自动打开面板(便于验证)
    data_dir = os.path.join(os.environ["LOCALAPPDATA"], "LcscAdKit")
    os.makedirs(data_dir, exist_ok=True)
    with open(os.path.join(data_dir, "settings.json"), "w", encoding="utf-8") as f:
        f.write('{\n  "auto_open_plugin": true\n}\n')
    print("[OK] settings.json(auto_open_plugin=true)")
    print("DEPLOY DONE")


if __name__ == "__main__":
    main()
