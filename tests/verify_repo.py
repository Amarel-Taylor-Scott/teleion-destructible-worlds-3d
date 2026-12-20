#!/usr/bin/env python3
"""Repository integrity, JS syntax, JSON validation, relative asset path, and hygiene verifier."""

from __future__ import annotations

import json
import pathlib
import re
import subprocess
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_PREVIEW_BYTES = 500 * 1024
SECRET_PATTERNS = (
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
)


def check_js_syntax() -> int:
    js_files = sorted(REPO_ROOT.rglob("*.js"))
    assert js_files, "No .js files found"
    for js in js_files:
        proc = subprocess.run(["node", "--check", str(js)], capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            raise AssertionError(f"node --check failed for {js.relative_to(REPO_ROOT)}:\n{proc.stderr}")
    return len(js_files)


def check_json_files() -> int:
    json_files = sorted(REPO_ROOT.rglob("*.json"))
    assert json_files, "No .json files found"
    for jf in json_files:
        json.loads(jf.read_text(encoding="utf-8"))
    return len(json_files)


def check_relative_paths() -> int:
    checked = 0
    # 1. Check index.html and games/*/index.html relative href/src attributes
    html_files = sorted(REPO_ROOT.rglob("*.html"))
    for hf in html_files:
        txt = hf.read_text(encoding="utf-8")
        for ref in re.findall(r"""(?:src|href)=["']([^"'#?]+)(?:[?#][^"']*)?["']""", txt):
            if ref.startswith(("http://", "https://", "data:", "mailto:")):
                continue
            target = (hf.parent / ref).resolve()
            if not target.exists():
                raise AssertionError(f"Broken HTML relative path in {hf.relative_to(REPO_ROOT)}: {ref}")
            checked += 1

    # 2. Check JS ES module imports and relative asset/config fetches
    for jf in sorted(REPO_ROOT.rglob("*.js")):
        txt = jf.read_text(encoding="utf-8")
        # ES module import/export paths
        for ref in re.findall(r"""(?:import|export)\s+(?:[^"']+?\s+from\s+)?["'](\.\.?/[^"']+)["']""", txt):
            target = (jf.parent / ref).resolve()
            if not target.exists():
                raise AssertionError(f"Broken JS import in {jf.relative_to(REPO_ROOT)}: {ref}")
            checked += 1
        # Relative config/texture asset paths (skip ./cartridge.json inside engines/ which resolves against games/<id>/)
        for ref in re.findall(r"""["'](\.\./\.\./(?:config|textures|engines|games)/[^"']+)["']""", txt):
            target = (jf.parent / ref).resolve()
            if not target.exists():
                raise AssertionError(f"Broken JS asset path in {jf.relative_to(REPO_ROOT)}: {ref}")
            checked += 1
    return checked


def check_sizes_and_hygiene() -> int:
    em_dash = "\u2014"
    en_dash = "\u2013"
    forbidden_daemon = "".join(["oll", "ama"])
    forbidden_port = "".join(["11", "434"])
    text_exts = {".md", ".js", ".json", ".html", ".css", ".py", ".yml", ".yaml", ".txt", ".sh"}
    checked_files = 0
    for f in sorted(REPO_ROOT.rglob("*")):
        if not f.is_file() or ".git" in f.parts:
            continue
        checked_files += 1
        size = f.stat().st_size
        if size > MAX_FILE_BYTES:
            raise AssertionError(f"File exceeds 2 MB cap: {f.relative_to(REPO_ROOT)} ({size} bytes)")
        if "previews" in f.parts and f.suffix.lower() == ".png" and size > MAX_PREVIEW_BYTES:
            raise AssertionError(f"Preview exceeds 500 KB cap: {f.relative_to(REPO_ROOT)} ({size} bytes)")
        if f.suffix.lower() in text_exts or f.name in {"LICENSE", ".gitignore"}:
            txt = f.read_text(encoding="utf-8")
            if em_dash in txt:
                raise AssertionError(f"Em dash found in {f.relative_to(REPO_ROOT)}")
            if en_dash in txt:
                raise AssertionError(f"En dash found in {f.relative_to(REPO_ROOT)}")
            low = txt.lower()
            if forbidden_daemon in low or forbidden_port in low:
                raise AssertionError(f"Forbidden local daemon reference in {f.relative_to(REPO_ROOT)}")
            for pat in SECRET_PATTERNS:
                if pat.search(txt):
                    raise AssertionError(f"Secret token pattern in {f.relative_to(REPO_ROOT)}")
    return checked_files


def main() -> int:
    js_n = check_js_syntax()
    json_n = check_json_files()
    ref_n = check_relative_paths()
    file_n = check_sizes_and_hygiene()
    print(
        json.dumps(
            {
                "status": "passed",
                "js_files_checked": js_n,
                "json_files_checked": json_n,
                "relative_paths_verified": ref_n,
                "total_files_audited": file_n,
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
