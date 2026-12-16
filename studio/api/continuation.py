"""Stream the cleaned degree-one parameter sheaf on an induced subgraph."""

from functools import lru_cache
from math import prod
from operator import index

import DSGRN

# Mixed-2 fits in this budget (1,600 x 64 top cells). On larger grids keep
# at least the endpoints of one edge. A shared-face graph is temporary.
_CACHED_TOP_CELLS = 250_000


class _Coboundary:
    """Column elimination for the single differential C^0 -> C^1 over GF(2).

    Rows are (parameter, displayed Morse vertex) pairs. A set stores the
    nonzero entries of a column, so symmetric difference is binary addition.
    """

    def __init__(self):
        self.pivots = {}
        self.c0 = self.c1 = self.boundary = 0

    def add_column(self, rows):
        self.c0 += 1
        while rows:
            pivot = max(rows)
            if pivot not in self.pivots:
                self.pivots[pivot] = rows
                break
            rows.symmetric_difference_update(self.pivots[pivot])

    def dimensions(self):
        rank = len(self.pivots)
        return {
            "c0": self.c0,
            "c1": self.c1,
            "rank": rank,
            "h0": self.c0 - rank,
            "h1": self.c1 - rank,
            "boundary": self.boundary,
        }


def _endpoint(parameter, level, prune):
    graph, stg, grading = DSGRN.Blowup.ConleyMorseGraph(
        parameter, level=level, legacy=False, prune_grad=prune
    )
    labels = {v: graph.vertex_label(v)[0] for v in graph.vertices()}
    supports = {label: set() for label in labels.values()}
    for cell in stg.digraph.vertices():
        grade = grading.value(cell)
        if grade in labels:
            supports[labels[grade]].add(cell)
    return graph, stg, supports


def _boundary_labels(graph, stg, supports):
    """A one-sided copy has the endpoint's exact transitions and SCCs.

    Its cleaned columns are identities on sets retained by both rules.
    The unpruned DSGRN criterion keeps nonzero indices and cyclic SCCs.
    This test uses the existing endpoint ranks without a second reduction.
    """
    for grade in graph.vertices():
        label, size, ranks = graph.vertex_label(grade)
        if size == 1 and not any(ranks):
            cell = next(iter(supports[label]))
            if cell not in stg.digraph.adjacencies(cell):
                continue
        yield label


def _columns(face, left, right):
    """Encode two restrictions by nonzero rows in each surviving column.

    Every endpoint SCC lies in one SCC of the union. A representative gives
    its only possible parent. Check containment on the full support, and
    omit face columns that vanish under both restriction maps.
    """
    source = DSGRN.Blowup.ConleyMorseSetsFromSTG(face, prune_grad=False)
    owner = {cell: grade for grade, cells in source.items() for cell in cells}
    active = {}
    for side, target in (("left", left), ("right", right)):
        for label, cells in sorted(target.items()):
            grade = owner.get(next(iter(cells)))
            if grade is None or not cells.issubset(source[grade]):
                continue
            if grade not in active:
                active[grade] = {
                    "grade": grade,
                    "cells": len(source[grade]),
                    "left": [],
                    "right": [],
                }
            active[grade][side].append(label)
    return [active[grade] for grade in sorted(active)]


def compute_continuation(pg, ids: list[int], level: int, prune: bool, cohomology: bool, progress):
    """Compute each selected codimension-one crossing, ordered by parameter ID.

    In DSGRN_sheaves' dim=1 convention the parameter regions are 1-cells.
    An isolated region or a leaf also has one distinct one-sided 0-cell.
    These boundary cells contribute to cohomology but are not crossings.
    """
    from DSGRN_sheaves import stg_union

    selected = {index(i) for i in ids}
    if not selected or min(selected) < 0 or max(selected) >= pg.size():
        raise ValueError("Select at least one valid parameter region.")
    if level not in range(4):
        raise ValueError("Expected a rook-field level from 0 to 3.")

    neighbors = {i: selected.intersection(pg.adjacencies(i, "codim1")) for i in sorted(selected)}
    total = len(selected) + sum(len(js) for js in neighbors.values()) // 2
    progress(0, total)
    seen = set()
    edges = []
    delta = _Coboundary() if cohomology else None
    net = pg.network()
    top_cells = prod(2 * (max(1, len(net.outputs(k))) + 2) for k in range(net.size()))

    @lru_cache(maxsize=max(2, _CACHED_TOP_CELLS // top_cells))
    def endpoint(i):
        graph, stg, supports = _endpoint(pg.parameter(i), level, prune)
        if i not in seen:
            if delta is not None:
                delta.c1 += len(supports)
                if len(neighbors[i]) < 2:
                    delta.boundary += 1
                    for label in _boundary_labels(graph, stg, supports):
                        delta.add_column({(i, label)})
            seen.add(i)
            progress(len(seen) + len(edges), total)
        return stg, supports

    try:
        for i, adjacent in neighbors.items():
            if not adjacent:
                if delta is not None:
                    endpoint(i)
                else:
                    seen.add(i)
                    progress(len(seen) + len(edges), total)
            for j in sorted(k for k in adjacent if k > i):
                a, left = endpoint(i)
                b, right = endpoint(j)
                columns = _columns(stg_union([a, b], pg), left, right)
                if delta is not None:
                    for column in columns:
                        rows = {(i, label) for label in column["left"]}
                        rows.update((j, label) for label in column["right"])
                        delta.add_column(rows)
                edges.append({"a": i, "b": j, "columns": columns})
                progress(len(seen) + len(edges), total)
    finally:
        endpoint.cache_clear()
    return {"edges": edges, "cohomology": delta.dimensions() if delta is not None else None}
