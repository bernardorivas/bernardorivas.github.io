"""Package the standalone Vite build and a private, loopback-only launcher."""

import argparse
import re
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
MODULES = (
    "__init__", "continuation", "dynamics", "isolation", "jobs", "main",
    "networks", "protection", "snapshot", "study",
    "sampling", "ParameterGeometry", "ConstrainedSampling", "LogSampler", "ParameterRanges", "LogVolume",
)


def read(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"Expected a regular file at {path}")
    return path.read_bytes()


def local_files(dist):
    """Only include named sources and the assets referenced by this build."""
    if any(p.is_symlink() for p in (ROOT / "api", dist, dist / "assets")):
        raise ValueError("Package from regular directories.")
    files = {name: read(ROOT / name) for name in ("INSTALL.md", "start.py", "requirements.lock")}
    for module in MODULES:
        name = f"api/{module}.py"
        files[name] = read(ROOT / name)
    for name in ("index.html", "favicon.svg", "LICENSE", "licenses.md"):
        files["dist/" + name] = read(dist / name)

    html = files["dist/index.html"].decode()
    scripts = re.findall(r'src="/assets/(index-[\w-]+\.js)"', html)
    styles = re.findall(r'href="/assets/(index-[\w-]+\.css)"', html)
    if len(scripts) != 1 or len(styles) != 1 or 'href="/favicon.svg"' not in html or "/dsgrn/" in html:
        raise ValueError("Use the standalone Vite build with VITE_API_ORIGIN empty.")
    assets = dist / "assets"
    css = read(assets / styles[0])
    urls = re.findall(r"""url\(["']?([^()"']+)["']?\)""", css.decode())
    if not urls or not all(re.fullmatch(r"/assets/inter-[\w-]+\.woff2", url) for url in urls):
        raise ValueError("Expected standalone Inter font URLs in the stylesheet.")
    files["dist/assets/" + styles[0]] = css
    files["dist/assets/" + scripts[0]] = read(assets / scripts[0])
    for url in urls:
        files["dist" + url] = read(dist / url.lstrip("/"))
    return files


def package(dist, output):
    archive = BytesIO()
    with ZipFile(archive, "w") as bundle:
        for name, data in sorted(local_files(dist).items()):
            entry = ZipInfo("DSGRN-Studio/" + name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            bundle.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(archive.getvalue())
    print(sha256(archive.getbuffer()).hexdigest(), output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("standalone_dist", type=Path)
    parser.add_argument("output_zip", type=Path)
    args = parser.parse_args()
    package(args.standalone_dist, args.output_zip)
