"""Resolve a study in parameter-index space, then compute exactly that subgraph."""

from importlib.util import find_spec
from math import ceil
from shutil import which
from typing import Annotated, Literal

import networkx as nx
from pydantic import BaseModel, ConfigDict, Field

from .networks import describe_parameter, essential_ids, parse_network, select_ids

# Bound optional offline field data across a batch, even for local research jobs.
_VOLUME_BATCH_TOP_CELLS = 1_000_000

Point = Annotated[dict[Annotated[str, Field(max_length=144)], Annotated[float, Field(gt=0, allow_inf_nan=False)]],
                  Field(min_length=1, max_length=512)]


class Network(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    spec: str = Field(min_length=1, max_length=16384)


class Study(Network):
    name: str = Field(min_length=1, max_length=96, pattern=r"^[^\x00-\x1f\x7f]+$")
    scope: Literal["single", "neighbors", "factor", "subset", "all"]
    seed: int = 0
    indices: list[int] = Field(default_factory=list, max_length=20_000)
    axis: int = 0
    level: int = Field(3, ge=0, le=3)
    prune: bool = True
    point: Point | None = None
    products: list[Literal["field", "morse", "matrix", "continuation", "cohomology"]] = Field(max_length=5)

    def resolved(self):
        params = self.model_dump(exclude_none=True)
        requested = set(self.products)
        if "cohomology" in requested:
            requested.add("continuation")
        if "continuation" in requested:
            requested.add("morse")
        if "morse" in requested:
            requested.add("field")
        params["products"] = sorted(requested)
        params["indices"] = list(dict.fromkeys(self.indices)) if self.scope == "subset" else []
        if self.scope != "factor":
            params["axis"] = 0
        if self.scope in ("all", "subset"):
            params["seed"] = 0
        return params


def prepare(config, *, public=False):
    pg, info = parse_network(config["spec"], public=public)
    if config.get("point") is not None:
        from .ParameterGeometry import locate_parameter

        if config["scope"] not in ("single", "neighbors", "factor") or locate_parameter(pg, config["point"]) != config["seed"]:
            raise ValueError("The supplied parameter vector must match the selected seed ID.")
    products = config["products"]
    if "morse" in products and which("dot") is None:
        raise ValueError("Install the Graphviz dot executable to display Conley–Morse graphs.")
    if "continuation" in products and find_spec("DSGRN_sheaves") is None:
        raise ValueError("Install DSGRN_sheaves from faster-dsgrn to compute shared faces.")
    if products and (info["cells"] > 32_000_000 or info["topCells"] > 500_000):
        raise ValueError(
            "This cubical grid exceeds this worker’s memory budget. Choose parameter graph only or simplify the network."
        )
    if "matrix" in products and info["cells"] > 262_144:
        raise ValueError(
            "The full matrix exceeds the worker budget of 262,144 cubical cells. Choose Conley–Morse graphs for rank labels."
        )
    ids = select_ids(pg, config["scope"], config["seed"], config["indices"], config["axis"], 2_000 if public else 20_000)
    if not ids:
        raise ValueError("Select at least one parameter.")
    if public and products:
        if (info["cells"] > 16_000_000 or info["topCells"] > 250_000
                or len(ids) * info["cells"] > 32_000_000):
            raise ValueError("This grid exceeds the public dynamics budget. Select fewer IDs or run locally.")
        if "matrix" in products and (info["cells"] > 65_536 or len(ids) * info["cells"] > 1_000_000):
            raise ValueError("This selection exceeds the public connection matrix budget.")
    if products and len(ids) * info["cells"] > 400_000_000:
        raise ValueError(
            "This dynamics run exceeds the local batch budget. Choose a smaller subset or neighborhood."
        )
    if "matrix" in products and len(ids) * info["cells"] > 8_000_000:
        raise ValueError(
            "Choose fewer parameters for the full matrix, or compute just the Conley ranks."
        )
    if "continuation" in products:
        selected = set(ids)
        edges = sum(j > i and j in selected for i in ids for j in pg.adjacencies(i, "codim1"))
        if edges * info["cells"] > (32_000_000 if public else 400_000_000):
            raise ValueError("Too many shared faces for this grid. Select fewer neighbors.")
    return pg, info, ids


def estimate(study, *, public=False):
    config = study.resolved()
    pg, info, ids = prepare(config, public=public)
    subset = set(ids)
    edges = sum(i < j and j in subset for i in ids for j in pg.adjacencies(i, "codim1"))
    if public and edges > 12_000:
        raise ValueError("This selection exceeds the public limit of 12,000 edges.")
    p = config["products"]
    n, top, cells = len(ids), info["topCells"], info["cells"]
    # Planning estimates anchored at ordinary Mixed-2, including persistence.
    # Memory is an approximate peak working set, not total storage over a run.
    per = 0.00010 + (0.000014 * top + 0.000000155 * cells if p else 0)
    seconds = n * (per + (0.000003 * cells if "matrix" in p else 0))
    memory = 220 + (top * 1150 + cells * 14) / 1e6 if p else 180
    if "matrix" in p:
        memory += cells * 0.002
    if "continuation" in p:
        seconds += n * per + edges * (0.000004 * top + 0.00000012 * cells) + 1
        memory += 180 + (min(n * top, 250_000) + 2 * top) * 0.001
    storage = n * (1200 + (min(top, 4096) * 90 if p else 0)) + edges * 80
    if "field" in p and top > 4096 and n * top <= _VOLUME_BATCH_TOP_CELLS:
        storage += n * min(top, 120_000) * 12
    return {
        "count": n,
        "edges": edges,
        "seconds": seconds,
        "memoryMB": ceil(memory),
        "bytes": storage,
    }


class GraphTypes:
    """Use directed isomorphism with Conley rank labels, as in DSGRN."""

    def __init__(self):
        self.reps = {}
        self.count = 0

    def assign(self, morse):
        graph = nx.DiGraph()
        graph.add_nodes_from((v["id"], {"ranks": tuple(v["ranks"])}) for v in morse["vertices"])
        graph.add_edges_from(morse["edges"])
        key = tuple(
            sorted(
                (a["ranks"], graph.in_degree(v), graph.out_degree(v))
                for v, a in graph.nodes(data=True)
            )
        )
        bucket = self.reps.setdefault(key, [])
        for k, rep in bucket:
            if nx.is_isomorphic(graph, rep, node_match=lambda a, b: a["ranks"] == b["ranks"]):
                return k
        bucket.append((self.count, graph))
        self.count += 1
        return self.count - 1


def run_public_study(config, progress, save):
    return run_study(config, progress, save, public=True)


def run_study(config, progress, save, *, public=False):
    from .dynamics import compute_parameter

    pg, info, ids = prepare(config, public=public)
    included = set(ids)
    essential = essential_ids(pg, ids)
    products = [k for k in config["products"] if k in ("field", "morse", "matrix")]
    types = GraphTypes()
    nodes = {}
    region_graph = nx.Graph()
    stage = "Computing dynamics" if products else "Building parameter graph"
    progress(stage, 0, len(ids))
    include_volume = len(ids) * info["topCells"] <= _VOLUME_BATCH_TOP_CELLS
    for done, i in enumerate(ids, 1):
        detail = describe_parameter(pg, i)
        if config.get("point") is not None and i == config["seed"]:
            detail["Parameter"] = config["point"]
        detail.update(compute_parameter(pg, i, config["level"], config["prune"], products,
                                        include_volume=include_volume))
        node = {"id": i, "essential": i in essential, "neighbors": [j for j in detail["neighbors"] if j in included]}
        if "morse" in detail:
            graph = detail["morse"]
            node.update(kind=types.assign(graph), sinks=graph["sinks"], sets=len(graph["vertices"]))
            region_graph.add_node(i)
            for j in node["neighbors"]:
                if j in nodes and nodes[j]["kind"] == node["kind"]:
                    region_graph.add_edge(i, j)
        nodes[i] = node
        save(i, detail)
        if done % max(1, len(ids) // 100) == 0 or done == len(ids):
            progress(stage, done, len(ids))
    components = sorted(nx.connected_components(region_graph), key=min)
    for region, members in enumerate(components):
        for i in members:
            nodes[i]["region"] = region
    result = {
        "nodes": list(nodes.values()),
        "info": info,
        "types": types.count,
        "regions": len(components),
        "edges": sum(len(n["neighbors"]) for n in nodes.values()) // 2,
    }
    if "continuation" in config["products"]:
        from .continuation import compute_continuation

        def advance(done, total):
            if done % max(1, total // 100) == 0 or done == total:
                progress("Computing shared faces", done, total)

        result["continuation"] = compute_continuation(
            pg, ids, config["level"], config["prune"], "cohomology" in config["products"], advance
        )
    return result
