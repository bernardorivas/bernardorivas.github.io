"""Rebuild the public examples from fixed specifications without opening a run database."""

import argparse
import json
from math import prod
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

    if initial not in details:
        raise ValueError(f"Missing initial parameter {initial} in {slug}")
    for i, detail in details.items():
        graph = detail["morse"]
        graph["svg"] = native_svg(graph.pop("dot"))
        svg = ElementTree.fromstring(graph["svg"])
        if len(svg.findall(".//{*}g[@class='node']")) != len(graph["vertices"]):
            raise ValueError(f"Incorrect diagram for {slug} parameter {i}")
        if not detail["field"]["cells"] or ("matrix" in config["products"] and "matrix" not in detail):
            raise ValueError(f"Incomplete results for {slug} parameter {i}")
        field = detail["field"]
        if field["sliced"]:
            volume = field.get("volume", {})
            if any(len(volume.get(key, [])) != prod(field["shape"]) for key in ("grades", "masks")):
                raise ValueError(f"Incomplete phase volume for {slug} parameter {i}")

    # Omit machine-dependent timestamps and durations from the static examples.
    job = dict(id=slug, config=config, state="completed", done=len(details), total=len(details),
               stage="Completed", error=None, created=0, elapsed=0, initial=initial)
    payload = _payload(job, result, details.__getitem__)
    (OUTPUT / f"{slug}.b64").write_bytes(payload.encode("ascii"))
    print(f"{slug}: {counts[0]} parameters, {counts[1]} edges, Betti {counts[2:]}, {len(payload)} bytes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("examples", nargs="*", metavar="SLUG", help="mixed-2, emt-6d or repressilator. Omit to rebuild all assets.")
    selected = parser.parse_args().examples
    examples = json.loads((ROOT / "src" / "examples.json").read_text(encoding="utf-8"))
    OUTPUT.mkdir(exist_ok=True)
    if not selected:
        networks = [inspect_network(item["spec"]) | {"spec": item["spec"]} for item in examples]
        (OUTPUT / "networks.json").write_text(json.dumps(networks, indent=2) + "\n", encoding="utf-8")
        generate_logic()

    designs = {item["name"]: item for item in examples}
    mixed = Study(**designs["Mixed-2"], scope="all", products=["matrix", "cohomology"])
    ring = Study(**designs["Repressilator"], scope="all", products=["matrix", "cohomology"])
    # The 6D grid exceeds the local full-matrix budget. Compute the native Conley ranks.
    emt = Study(**designs["EMT 6D"], scope="subset", indices=[0, 5_390_784], products=["cohomology"])
    studies = {
        "mixed-2": (mixed, 47, (1600, 5600, 10849, 5)),
        "repressilator": (ring, 13, (27, 54, 28, 2)),
        "emt-6d": (emt, 0, (2, 1, 4, 0)),
    }
    if set(selected) - studies.keys():
        parser.error("Choose mixed-2, emt-6d or repressilator.")
    for slug in selected or studies:
        generate(slug, *studies[slug])
