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
_MAX_SLICE_CELLS = 4096
_MAX_VOLUME_CELLS = 120_000
_MAX_EXTRA_EDGES = 32_768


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


def validate_slice(shape, axes, fixed):
    if (len(axes) not in (2, 3) or len(set(axes)) != len(axes)
            or any(type(a) is not int or a not in range(len(shape)) for a in axes)):
        raise ValueError("Choose two or three distinct axes in the network.")
    if len(fixed) != len(shape) or any(type(c) is not int or not 0 <= c < b for c, b in zip(fixed, shape)):
        raise ValueError("Choose a valid nonfringe coordinate for each axis of this grid.")
    if prod(shape[a] for a in axes) > _MAX_SLICE_CELLS:
        raise ValueError("This slice exceeds the display budget. Select fewer axes.")


def _volume(stg, grading):
    """Encode the entire nonfringe field, or omit it if the sparse edge budget is exceeded."""
    grid = stg.complex()
    dim = grid.dimension()
    # Top cells are contiguous in native ID order. Removing the fringe gives first-axis-fastest dense indices.
    physical = sorted(x for x in grid(dim) if not grid.rightfringe(x))
    flat = {x: i for i, x in enumerate(physical)}
    bits = {0: 1 << (2 * dim)}
    stride = 1
    for k, padded in enumerate(grid.boxes()):
        bits[-stride] = 1 << (2 * k)
        bits[stride] = 1 << (2 * k + 1)
        stride *= padded

    grades, masks, extra = [], [], []
    for i, x in enumerate(physical):
        grades.append(grading.value(x))
        mask = 0
        for y in sorted(stg.digraph.adjacencies(x)):
            if y not in flat:
                continue
            bit = bits.get(y - x)
            if bit is None:
                # Native transitions can move along several axes at once.
                if len(extra) >= _MAX_EXTRA_EDGES:
                    return None
                extra.append([i, flat[y]])
            else:
                mask |= bit
        masks.append(mask)
    result = {"grades": grades, "masks": masks}
    if extra:
        result["extra"] = extra
    return result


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
        validate_slice(shape, axes, fixed)

    # PyCHomP varies the first axis fastest. Keep only edges induced by the selected plane or cube.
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


def compute_parameter(pg, i: int, level: int, prune: bool, products: list[str], *, include_volume=True) -> dict:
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
        field = _field(stg, grading, result.get("morse"))
        if include_volume and field["sliced"] and prod(field["shape"]) <= _MAX_VOLUME_CELLS:
            volume = _volume(stg, grading)
            if volume is not None:
                field["volume"] = volume
        result["field"] = field
    return result


def compute_slice(
    pg, i: int, level: int, axes: list[int], fixed: list[int], morse: dict | None = None
) -> dict:
    """Get the induced plane or cube of the original field without another homology reduction."""
    i, level = index(i), index(level)
    _validate(pg, i, level)
    net = pg.network()
    shape = [2 * max(1, len(net.outputs(k))) + 3 for k in range(pg.dimension())]
    validate_slice(shape, axes, fixed)
    stg = DSGRN.Blowup.CubicalBlowupGraph(pg.parameter(i), level=level, legacy=False)
    _, grading = _flow_grading(stg.complex(), stg.adjacencies())
    return _field(stg, grading, morse, axes, fixed)
