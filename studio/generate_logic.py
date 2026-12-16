"""Generate the Pages logic counts in the same template and node order as networks.json."""

import json
from pathlib import Path

import DSGRN as D

ROOT = Path(__file__).resolve().parent


def generate_logic():
    designs = json.loads((ROOT / "src/examples.json").read_text(encoding="utf-8"))
    networks = json.loads((ROOT / "examples/networks.json").read_text(encoding="utf-8"))
    tables = []
    for design, info in zip(designs, networks, strict=True):
        if design["spec"] != info["spec"]:
            raise ValueError("Regenerate networks.json before generating logic counts.")
        lines = [":".join(line.split(":")[:2]).strip() for line in design["spec"].splitlines() if line.strip()]
        table = {}
        for flag in ("", "E", "B", "BE"):
            spec = "\n".join(line + (f" : {flag}" if flag else "") for line in lines)
            graph = D.ParameterGraph(D.Network(spec, edge_blowup="none"))
            # The native factor tables change with these flags. Threshold orders do not.
            if [graph.ordersize(i) for i in range(graph.dimension())] != [f["order"] for f in info["factors"]]:
                raise ValueError(f"Unexpected threshold orders in {design['name']}.")
            table[flag] = [graph.logicsize(i) for i in range(graph.dimension())]
        tables.append(table)
    (ROOT / "examples/logic.json").write_text(json.dumps(tables, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    generate_logic()
