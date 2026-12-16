"""Package a completed run with Studio's single-module Vite build for offline use."""

import gzip
import json
import re
from base64 import b64encode
from collections.abc import Callable
from html import escape
from io import BytesIO
from pathlib import Path

_MAX_BYTES = 64 * 1024 * 1024
_POLICY = (
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
    "script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; "
    'img-src data: blob:; connect-src data: blob:">'
)


def _payload(job, result, detail):
    """Compress one parameter at a time, counting UTF-8 bytes before compression."""

    def encode(value):
        return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))

    output = BytesIO()
    with gzip.GzipFile(fileobj=output, mode="wb", compresslevel=5, mtime=0) as archive:

        def write(value):
            data = value.encode("utf-8")
            if archive.tell() + len(data) > _MAX_BYTES:
                raise ValueError(
                    "Interactive HTML exceeds 64 MiB of run data. Select fewer parameters."
                )
            archive.write(data)

        write('{"job":')
        write(encode(job))
        write(',"result":')
        write(encode(result))
        write(',"details":{')
        for position, node in enumerate(result["nodes"]):
            i = node["id"]
            write(("," if position else "") + encode(str(i)) + ":")
            write(encode(detail(i)))
        write("}}")
    return b64encode(output.getbuffer()).decode("ascii")


def export_html(dist: Path, job: dict, result: dict, detail: Callable[[int], dict]) -> str:
    """Embed the built assets and base64-only run data before the app starts."""

    def uri(path, mime):
        return f"data:{mime};base64," + b64encode(path.read_bytes()).decode("ascii")

    def font(match):
        return 'url("' + uri(dist / "assets" / match[1], "font/woff2") + '")'

    try:
        html = (dist / "index.html").read_text(encoding="utf-8")
        script = re.search(r'<script\b[^>]*src="/assets/([\w.-]+\.js)"[^>]*></script>', html)
        style = re.search(r'<link\b[^>]*href="/assets/([\w.-]+\.css)"[^>]*>', html)
        if not script or not style:
            raise ValueError("Expected a single-module Studio build. Run npm run build in Studio.")
        js = (dist / "assets" / script[1]).read_text(encoding="utf-8")
        css = (dist / "assets" / style[1]).read_text(encoding="utf-8")
        css = re.sub(r"""url\(["']?/assets/([\w.-]+\.woff2)["']?\)""", font, css)
        if 'href="/favicon.svg"' in html:
            icon = uri(dist / "favicon.svg", "image/svg+xml")
            html = html.replace('href="/favicon.svg"', f'href="{icon}"')
    except OSError as exc:
        raise ValueError("Studio assets are unavailable. Run npm run build in Studio.") from exc

    html = html.replace("<head>", "<head>" + _POLICY, 1)
    for filename in ("LICENSE", "licenses.md"):
        path = dist / filename
        if path.is_file():
            notice = escape(path.read_text(encoding="utf-8"))
            html = html.replace("</body>", f"<pre hidden>{notice}</pre></body>", 1)
    css = re.sub(r"</(?=style)", r"<\\/", css, flags=re.IGNORECASE)
    js = re.sub(r"</(?=script)", r"<\\/", js, flags=re.IGNORECASE)
    html = html.replace(style[0], f"<style>{css}</style>", 1)
    data = _payload(job, result, detail)
    return html.replace(
        script[0],
        f'<script id="studio-data" type="application/octet-stream">{data}</script>'
        f'<script type="module">{js}</script>',
        1,
    )
