"""JSON-ready cubical dynamics for a single DSGRN parameter.

Cell IDs are indices in the padded blowup grid. Only nonfringe cells are
displayed. The full graph, including its fringe, always determines the SCCs.
"""

from itertools import product
from math import prod
from operator import index

import DSGRN
import pychomp
from DSGRN.Blowup.ComputeMorseGraph import _materialize_grading
from DSGRN.Blowup.FlowGrading import _flow_grading

# Small fields include every plane so changing a slice is entirely local.
_MAX_FIELD_CELLS = 4096


def _validate(pg, i, level):
    if not 0 <= i < pg.size():
        raise ValueError("Parameter index is outside this parameter graph")
    if level not in range(4):
        raise ValueError("Select a rook-field level from 0 to 3")


def _morse(graph, grading):
    """Keep both the displayed Morse ID and the underlying SCC grade."""
    vertices = {}
    for grade in graph.vertices():
        display_id, size, ranks = graph.vertex_label(grade)
        vertices[grade] = {
            "id": display_id,
            "grade": grade,
            "size": size,
            "ranks": list(ranks),
            "support": [],
            "sink": not graph.adjacencies(grade),
        }
    grid = grading.complex()
    for x in grid(grid.dimension()):
        vertex = vertices.get(grading.value(x))
        if vertex is not None:
            vertex["support"].append(x)
    return {
        "vertices": sorted(vertices.values(), key=lambda v: v["id"]),
        "edges": sorted([vertices[u]["id"], vertices[v]["id"]] for u, v in graph.edges()),
        "sinks": sum(v["sink"] for v in vertices.values()),
        "dot": DSGRN.Blowup.PlotMorseGraph(graph, label="s:c").source,
    }


def _matrix(connection):
    """Sparse F2 differential. Columns are sources and rows are targets."""
    complex_ = connection.complex()
    generators = []
    edges = []
    for degree in range(complex_.dimension() + 1):
        for x in complex_(degree):
            boundary = sorted(complex_.boundary({x}))
            generators.append(
                {
                    "id": x,
                    "grade": connection.value(x),
                    "degree": degree,
                    "boundary": boundary,
                }
            )
            edges.extend([x, y] for y in boundary)
    return {"generators": generators, "edges": edges}


def _field(stg, grading, morse, axes=None, fixed=None):
    grid = stg.complex()
    shape = [b - 1 for b in grid.boxes()]
    dim = len(shape)
    vertices = morse["vertices"] if morse is not None else []
    by_grade = {v["grade"]: v["id"] for v in vertices}
    if axes is None:
        sliced = dim > 2 and prod(shape) > _MAX_FIELD_CELLS
        axes = list(range(min(2, dim)))
        # Open on an actual attractor when the Morse graph is available.
        anchor = next((v["support"][0] for v in vertices if v["sink"] and v["support"]), None)
        fixed = grid.coordinates(anchor) if anchor is not None else [b // 2 for b in shape]
    else:
        sliced = dim > len(axes)
        if any(not 0 <= c < b for c, b in zip(fixed, shape)):
            raise ValueError("Slice coordinates must lie in the nonfringe grid")

    # Iterate the requested plane directly. The first axis varies fastest in
    # PyCHomP. A plane is an induced subgraph, with no projected extra edges.
    ranges = [range(b) if not sliced or k in axes else (fixed[k],) for k, b in enumerate(shape)]
    cells = []
    top_shape = (1 << dim) - 1
    for point in product(*reversed(ranges)):
        coords = list(reversed(point))
        x = grid.cell_index(coords, top_shape)
        grade = grading.value(x)
        cells.append({"id": x, "coords": coords, "grade": grade, "morse": by_grade.get(grade)})
    ids = {cell["id"] for cell in cells}
    edges = [[x, y] for x in sorted(ids) for y in sorted(stg.digraph.adjacencies(x)) if y in ids]
    return {
        "shape": shape,
        "axes": axes,
        "fixed": fixed,
        "sliced": sliced,
        "cells": cells,
        "edges": edges,
    }


def compute_parameter(pg, i: int, level: int, prune: bool, products: list[str]) -> dict:
    """Compute only the requested products, sharing transitions and grading.

    Morse graphs include a phase view. The matrix product requests genuine
    PyCHomP connection maps in addition to any requested rank labels.
    """
    i, level = index(i), index(level)
    _validate(pg, i, level)
    requested = set(products)
    if requested - {"field", "morse", "matrix"}:
        raise ValueError("Unknown dynamics product")
    result = {"index": i}
    if not requested:
        return result

    stg = DSGRN.Blowup.CubicalBlowupGraph(pg.parameter(i), level=level, legacy=False)
    if "matrix" in requested:
        dag, grading = _flow_grading(stg.complex(), stg.adjacencies())
        connection = pychomp.ConnectionMatrix(_materialize_grading(grading))
        result["matrix"] = _matrix(connection)
        if "morse" in requested:
            graph = DSGRN.Blowup.MorseGraph(stg, dag, grading, connection, prune_grad=prune)
    elif "morse" in requested:
        graph, grading = DSGRN.Blowup.ConleyMorseGraphFromSTG(stg, prune_grad=prune)
    else:
        _, grading = _flow_grading(stg.complex(), stg.adjacencies())

    if "morse" in requested:
        result["morse"] = _morse(graph, grading)
    if requested & {"field", "morse"}:
        result["field"] = _field(stg, grading, result.get("morse"))
    return result


def compute_slice(
    pg, i: int, level: int, axes: list[int], fixed: list[int], morse: dict | None = None
) -> dict:
    """Get one plane of the original field without another homology reduction.

    Provide two distinct axis indices and a coordinate vector of network
    dimension. Coordinates along the selected axes vary over the entire plane.
    Optional morse is the matching compute_parameter result's "morse" field.
    """
    i, level = index(i), index(level)
    _validate(pg, i, level)
    dim = pg.dimension()
    axes = [index(a) for a in axes]
    fixed = [index(c) for c in fixed]
    if len(axes) != 2 or len(set(axes)) != 2 or any(a not in range(dim) for a in axes):
        raise ValueError("Choose two distinct axes in the network")
    if len(fixed) != dim:
        raise ValueError("Provide one slice coordinate per network axis")
    stg = DSGRN.Blowup.CubicalBlowupGraph(pg.parameter(i), level=level, legacy=False)
    _, grading = _flow_grading(stg.complex(), stg.adjacencies())
    return _field(stg, grading, morse, axes, fixed)
