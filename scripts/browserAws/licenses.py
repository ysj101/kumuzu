"""Regenerate public/python-licenses.txt after pnpm browser-aws:vendor."""
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "src/browserAws/distribution"
manifest = json.loads((DIST / "manifest.json").read_text())
python = json.loads((DIST / "pyodide-lock.json").read_text())["info"]["python"]
version = manifest["distributionVersion"]
directory = ROOT / "public/browser-aws" / version
sections = [f"Python / Pyodide — {version}"]


def upstream(name, repository, tag, digest):
    url = f"https://raw.githubusercontent.com/{repository}/{tag}/LICENSE"
    with urlopen(url, timeout=30) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Review the new license before updating the digest: {url}")
    sections.extend([f"## {name} {tag}", url, data.decode()])


upstream("Pyodide", "pyodide/pyodide", manifest["pyodideVersion"],
         "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5")
upstream("CPython", "python/cpython", f"v{python}",
         "78b12c3a81360b357002334f0e70ea0e92eebf7a9b358805c03c48484945f3bb")

for package in manifest["packages"]:
    name, release = package["name"], package["version"]
    sections.append(f"## {name} {release} ({package['license']})")
    if name == "ssl":
        sections.append(f"See CPython v{python} above.")
    elif name == "libopenssl":
        upstream("OpenSSL", "openssl/openssl", "OpenSSL_" + release.replace(".", "_"),
                 "c32913b33252e71190af2066f08115c69bc9fddadf3bf29296e20c835389841c")
    elif name == "flask-cors":
        upstream(name, "corydolphin/flask-cors", release,
                 "134a20d852c0cf9e0f3c228767921b76f4bfc4af4a2fc7c4cc90f6b4fd407b5c")
    else:
        with ZipFile(directory / package["fileName"]) as wheel:
            files = sorted(path for path in wheel.namelist() if re.match(
                r".+\.dist-info/(licenses/.+|LICENSE.*|COPYING.*|NOTICE.*|AUTHORS.*|COPYRIGHT.*)$",
                path, re.I) and not path.endswith("/"))
            if not files:
                raise ValueError(f"No license found for {name}")
            for path in files:
                sections.extend([path, wheel.read(path).decode()])

text = "\n\n".join(section.strip() for section in sections)
(ROOT / "public/python-licenses.txt").write_text(
    "\n".join(line.rstrip() for line in text.splitlines()) + "\n", encoding="utf-8")
