"""Offline HTML exports keep user data separate from the compiled application."""

import gzip
import json
import re
from base64 import b64decode, b64encode
from pathlib import Path

import pytest

from api import snapshot


def unpack(html):
    tag = '<script id="studio-data" type="application/octet-stream">'
    start = html.index(tag) + len(tag)
    end = html.index("</script>", start)
    assert end < html.index('<script type="module">')
    return gzip.decompress(b64decode(html[start:end], validate=True))


@pytest.fixture
def dist(tmp_path):
    (tmp_path / "index.html").write_text(
        '<!doctype html><html><head><link rel="icon" href="/favicon.svg">'
        '<script type="module" crossorigin src="/assets/main.js"></script>'
        '<link rel="stylesheet" crossorigin href="/assets/style.css">'
        '</head><body><div id="root"></div></body></html>'
    )
    (tmp_path / "favicon.svg").write_text("<svg/>")
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "main.js").write_text('const example = "</ScRiPt>";')
    (assets / "style.css").write_text("@font-face{src:url('/assets/inter.woff2')}")
    (assets / "inter.woff2").write_bytes(b"\x00\xff")
    return tmp_path


def test_round_trip(dist):
    name = '</script><script>alert("θ")</script>'
    job = {"config": {"name": name}, "initial": 47}
    result = {"nodes": [{"id": 27}, {"id": 47}], "edges": 1}
    details = {27: {"morse": {"svg": "<svg>α</svg>"}}, 47: {"id": 47}}
    html = snapshot.export_html(dist, job, result, details.__getitem__)
    assert name not in html
    assert len(re.findall("</script>", html, re.IGNORECASE)) == 2
    assert "data:font/woff2;base64,AP8=" in html
    assert "data:image/svg+xml;base64," in html
    assert "/assets/" not in html
    assert "Content-Security-Policy" in html
    assert json.loads(unpack(html)) == {
        "job": job,
        "result": result,
        "details": {"27": details[27], "47": details[47]},
    }


def test_limit_counts_uncompressed_utf8_and_stops_reading(dist, monkeypatch):
    result = {"nodes": [{"id": 1}, {"id": 2}]}
    calls = []

    def detail(i):
        calls.append(i)
        return {"name": "θ" * 1000}

    monkeypatch.setattr(snapshot, "_MAX_BYTES", 1500)
    with pytest.raises(ValueError, match="MiB"):
        snapshot.export_html(dist, {}, result, detail)
    assert calls == [1]


def test_missing_assets(tmp_path):
    with pytest.raises(ValueError, match="npm run build"):
        snapshot.export_html(tmp_path, {}, {"nodes": []}, dict)


def test_built_studio():
    dist = Path(__file__).resolve().parents[1] / "dist"
    if not (dist / "index.html").is_file():
        pytest.skip("Run npm run build to test the compiled Studio application.")
    result = {"nodes": [{"id": 27}]}
    html = snapshot.export_html(dist, {}, result, lambda i: {"id": i})
    assert json.loads(unpack(html))["details"] == {"27": {"id": 27}}
    assert "/assets/" not in html
    assert '<script type="module" src=' not in html
    assert '<link rel="stylesheet"' not in html
    assert "<style>" in html
    fonts = list((dist / "assets").glob("*.woff2"))
    assert fonts
    for path in [dist / "favicon.svg", *fonts]:
        assert b64encode(path.read_bytes()).decode("ascii") in html
