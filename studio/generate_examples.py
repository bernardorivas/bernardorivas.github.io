"""Rebuild the public examples from fixed specifications without opening a run database."""

import json
from pathlib import Path
from xml.etree import ElementTree

from api.main import native_svg
from api.networks import inspect_network
from api.snapshot import _payload
from api.study import Study, run_study
from generate_logic import generate_logic

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "examples"


def generate(slug, study, initial, expected):
    config = study.resolved()
    details = {}
    result = run_study(config, lambda *_: None, details.__setitem__)
    continuation = result["continuation"]
    cohomology = continuation["cohomology"]
    counts = (len(details), len(continuation["edges"]), cohomology["h0"], cohomology["h1"])
    if counts != expected or result["edges"] != counts[1]:
        raise ValueError(f"{slug} has unexpected parameter, edge or cohomology counts: {counts}")

    for i, detail in details.items():
        graph = detail["morse"]
        graph["svg"] = native_svg(graph.pop("dot"))
        svg = ElementTree.fromstring(graph["svg"])
        if len(svg.findall(".//{*}g[@class='node']")) != len(graph["vertices"]):
            raise ValueError(f"Incorrect diagram for {slug} parameter {i}")
        if not detail["field"]["cells"] or ("matrix" in config["products"] and "matrix" not in detail):
            raise ValueError(f"Incomplete results for {slug} parameter {i}")

    # Omit machine-dependent timestamps and durations from the static examples.
    job = dict(id=slug, config=config, state="completed", done=len(details), total=len(details),
               stage="Completed", error=None, created=0, elapsed=0, initial=initial)
    payload = _payload(job, result, details.__getitem__)
    (OUTPUT / f"{slug}.b64").write_bytes(payload.encode("ascii"))
    print(f"{slug}: {counts[0]} parameters, {counts[1]} edges, Betti {counts[2:]}, {len(payload)} bytes", flush=True)


if __name__ == "__main__":
    examples = json.loads((ROOT / "src" / "examples.json").read_text(encoding="utf-8"))
    networks = [inspect_network(item["spec"]) | {"spec": item["spec"]} for item in examples]
    OUTPUT.mkdir(exist_ok=True)
    (OUTPUT / "networks.json").write_text(json.dumps(networks, indent=2) + "\n", encoding="utf-8")
    generate_logic()

    designs = {item["name"]: item for item in examples}
    mixed = Study(**designs["Mixed-2"], scope="all", products=["matrix", "cohomology"])
    generate("mixed-2", mixed, 47, (1600, 5600, 10849, 5))
    # The 6D grid exceeds the local full-matrix budget. Compute the native Conley ranks.
    emt = Study(**designs["EMT 6D"], scope="subset", indices=[0, 5_390_784], products=["cohomology"])
    generate("emt-6d", emt, 0, (2, 1, 4, 0))
