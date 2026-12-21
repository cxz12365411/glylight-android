#!/usr/bin/env python3
"""Bundle the offline studio for Chrome or Edge, optionally with one read-only image for a walkthrough."""
import argparse
from base64 import b64encode
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile

ASSETS = Path(__file__).resolve().parents[1] / 'app/src/main/assets'


def example(archive):
    """Only include the source pixels, original masks, unit and nominal labels. Never preload computed values."""
    with ZipFile(archive) as z:
        if z.getinfo("project.json").file_size > 4_000_000:
            raise ValueError("Use a small, single-image study for the example")
        data = json.loads(z.read("project.json"))
        rows = sorted(data["records"], key=lambda r: r["tube"])
        if not 1 <= len(rows) <= 12 or len({r["file"] for r in rows}) != 1:
            raise ValueError("Example must use one photograph with 1–12 tubes")
        ref = rows[0]
        name = ref["file"]
        kind = Path(name).suffix.lower().lstrip(".")
        mime = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}[kind]
        if not name.startswith("photos/") or z.getinfo(name).file_size > 15_000_000:
            raise ValueError("Invalid example photograph")
        raw = z.read(name)
        if hashlib.sha256(raw).hexdigest() != ref["hash"]:
            raise ValueError("Example image digest does not match the project")
        m = ref["model"]
        if len(m["centers"]) != len(rows) or any(r["model"] != m or r["known"] is None for r in rows):
            raise ValueError("A consistent example geometry and known labels are required")
        cfg = {"photo": b64encode(raw).decode(), "ext": kind, "mime": mime, "hash": ref["hash"],
               "model": m, "labels": [r["known"] for r in rows], "unit": data["project"]["unit"]}
        return "window.GlyExample=" + json.dumps(cfg, allow_nan=False, separators=(",", ":")).replace("<", "\\u003c") + ";"


def bundle(dest, study=None):
    digests = []

    def inline(js):
        if "</script" in js.lower():
            raise ValueError("Embedded closing tag is not supported")
        sha = b64encode(hashlib.sha256(js.encode("utf-8")).digest()).decode()
        digests.append("'sha256-" + sha + "'")
        return "<script>" + js + "</script>"

    html = (ASSETS / "index.html").read_text(encoding="utf-8")
    html = re.sub(r'<link rel="stylesheet" href="([\w.-]+)">',
                  lambda m: "<style>" + (ASSETS / m[1]).read_text(encoding="utf-8") + "</style>", html)
    html = re.sub(r'<script src="([\w.-]+)"></script>',
                  lambda m: inline((ASSETS / m[1]).read_text(encoding="utf-8")), html)
    if study:
        html = html.replace("<body>", "<body>" + inline(example(study)), 1)
    if 'script-src \'self\'' not in html or '<script src=' in html or not digests:
        raise RuntimeError("Check asset tags and the content security policy")
    html = html.replace("script-src 'self'", "script-src " + " ".join(digests), 1)
    html = html.replace("若长时间无响应，请更新 Android 系统 WebView。", "请在新版 Chrome 或 Edge 浏览器打开此文件，允许本地存储。")
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_bytes(html.encode('utf-8'))
    print("Wrote", dest, dest.stat().st_size, "bytes", len(digests), "scripts")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--example", type=Path, help="A single-photo GlyLight ZIP. Its image is embedded in the output.")
    opts = parser.parse_args()
    bundle(opts.output, opts.example)
