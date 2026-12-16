"""Validate Studio network text and address a bounded slice of a parameter graph."""

import json
import re
from collections import Counter
from functools import lru_cache
from math import factorial, prod
from pathlib import Path

import DSGRN as D

# IDs and counts cross the JSON boundary as JavaScript numbers. Checking these
# in Python also prevents overflow in ParameterGraph's uint64_t products.
_MAX_INTEGER = (1 << 53) - 1
_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_]{0,63}")
_TOKEN = re.compile(r"[A-Za-z0-9_]+|[^ \t]")


def _logic(expression, target):
    """Follow DSGRN's convention that '+' joins consecutive inputs into a factor."""
    inputs = set()
    partition = []
    depth = 0
    join = False
    last = ""
    for token in _TOKEN.findall(expression):
        if token == "(" and last != "~":
            depth += 1
        elif token == ")" and depth and last in ("input", ")"):
            depth -= 1
        elif token == "+" and last in ("input", ")"):
            join = True
        elif token == "~":
            if last == "~":
                raise ValueError(f"Repeated repression sign for {target}.")
        elif _NAME.fullmatch(token):
            if token in inputs:
                raise ValueError(f"Repeated input {token} for {target}.")
            inputs.add(token)
            if join:
                partition[-1] += 1
            else:
                partition.append(1)
            join = False
            token = "input"
        else:
            raise ValueError(
                f"Invalid logic for {target}. Check input names, +, ~ and parentheses."
            )
        last = token
    if depth or last in ("~", "+"):
        raise ValueError(f"Incomplete logic or unbalanced parentheses for {target}.")
    return inputs, sorted(partition)


def _validate(spec):
    # Network treats text without a colon as a file path. Duplicate targets
    # can also overrun native node tables. Validate all rows before construction.
    if not isinstance(spec, str) or not spec.strip():
        raise ValueError("Enter a network with one node per line.")
    if len(spec) > 16384 or re.search(r"[^\t\r\n -~]", spec):
        raise ValueError("Use at most 16,384 printable ASCII characters and whitespace.")
    nodes = {}
    outputs = Counter()
    lines = []
    for number, line in enumerate(spec.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        parts = [part.strip() for part in line.split(":")]
        flags = "".join(parts[2].split()) if len(parts) == 3 else ""
        if len(parts) not in (2, 3) or (len(parts) == 3 and flags not in ("E", "B", "EB", "BE")):
            raise ValueError(f"Use 'X : logic' with optional : E, : B, : EB or : BE on line {number}.")
        name = parts[0]
        if not _NAME.fullmatch(name):
            raise ValueError(
                f"Invalid node name on line {number}. Use up to 64 letters, digits "
                "and underscores, starting with a letter or digit."
            )
        if name in nodes:
            raise ValueError(f"Duplicate node {name}.")
        inputs, partition = _logic(parts[1], name)
        outputs.update(inputs)
        nodes[name] = (partition, flags)
        lines.append(line)

    unknown = outputs.keys() - nodes.keys()
    if unknown:
        raise ValueError(f"Unknown input {min(unknown)}. Declare each node on its own line.")
    return "\n".join(lines), nodes, [max(1, outputs[name]) for name in nodes]


@lru_cache(maxsize=256)
def _logic_count(path):
    # ParameterGraph uses one parameter per line of the installed resource.
    with path.open("rb") as resource:
        return sum(1 for _ in resource)


def parse_network(spec: str, *, public=False) -> tuple[D.ParameterGraph, dict]:
    """Build a graph only after validating the grammar, resources and sizes."""
    spec, nodes, thresholds = _validate(spec)
    dimension = len(nodes)
    if public and dimension > 6:
        raise ValueError("Public studies support up to six nodes. Larger networks can run locally.")
    boxes = prod(m + 1 for m in thresholds)
    top = prod(2 * (m + 2) for m in thresholds)  # Include the padded fringe.
    cells = top << dimension
    if cells > _MAX_INTEGER:
        raise ValueError("This grid is too large to represent its cell counts exactly in Studio.")

    directory = Path(D.configuration().get_path()) / "logic"
    size = 1
    factors = []
    for (name, (partition, flags)), m in zip(nodes.items(), thresholds):
        # ParameterGraph indexes Boolean tables by arity and output count alone.
        # Essentiality filters either family of tables independently.
        essential = "E" in flags
        boolean = "B" in flags
        suffix = ["B"] if boolean else partition
        key = "_".join(map(str, [sum(partition), m, *suffix]))
        resource = directory / (key + ("_E.dat" if essential else ".dat"))
        try:
            count = _logic_count(resource)
        except OSError:
            count = 0
        if not count:
            inputs = f"{sum(partition)} Boolean inputs" if boolean else f"factors {partition}"
            raise ValueError(f"Unsupported logic for {name}. No DSGRN table for {inputs} and {m} thresholds.")
        if public and count > 50_000:
            raise ValueError("This node's logic table is too large for the public service.")
        order = factorial(m)
        size *= count * order
        if size > _MAX_INTEGER:
            raise ValueError("This parameter graph exceeds Studio's exact integer range.")
        factor = {"name": name, "logic": count, "order": order, "essential": essential}
        if boolean:
            factor["boolean"] = True
        factors.append(factor)

    pg = D.ParameterGraph(D.Network(spec, edge_blowup="none"))
    if pg.size() != size:
        raise ValueError("The installed DSGRN logic tables disagree with this network.")
    return pg, {
        "spec": spec,
        "names": list(nodes),
        "size": size,
        "dimension": dimension,
        "boxes": boxes,
        "topCells": top,
        "cells": cells,
        "factors": factors,
    }


def inspect_network(spec: str, *, public=False) -> dict:
    return parse_network(spec, public=public)[1]


def essential_ids(pg, ids: list[int]) -> set[int]:
    """Test selected ambient parameters for membership in DSGRN's all-essential graph."""
    network = pg.network()
    if all(network.essential(d) for d in range(pg.dimension())):
        return set(ids)
    # The native graph caches inverse tables of logic hex codes, preserving Boolean
    # flags and order digits. Its index is out of range for a missing factor.
    # Work only on selected IDs, even for a large all-essential parameter space.
    spec = D.essential_network_spec(pg)
    essential = D.ParameterGraph(D.Network(spec, edge_blowup="none"))
    return {i for i in ids if 0 <= essential.index(pg.parameter(i)) < essential.size()}


def _check_id(pg, i):
    if type(i) is not int or not 0 <= i < pg.size():
        raise ValueError(f"Parameter IDs must be integers from 0 to {pg.size() - 1}.")


def select_ids(pg, scope: str, seed: int, indices: list[int], axis: int, limit: int) -> list[int]:
    """Select complete scopes. A limit violation never silently truncates a study."""
    if type(limit) is not int or limit < 1:
        raise ValueError("The selection limit must be a positive integer.")

    def check_size(count):
        if count > limit:
            raise ValueError(f"This selection exceeds the limit of {limit:,} parameters.")

    if scope == "all":
        check_size(pg.size())
        return list(range(pg.size()))
    if scope == "subset":
        if not isinstance(indices, list) or not indices:
            raise ValueError("Enter a nonempty list of parameter IDs.")
        selected = {}
        for i in indices:
            _check_id(pg, i)
            if i not in selected:
                check_size(len(selected) + 1)
                selected[i] = None
        return list(selected)

    _check_id(pg, seed)
    if scope == "single":
        return [seed]
    if scope == "neighbors":
        neighbors = pg.adjacencies(seed, "codim1")
        check_size(len(neighbors) + 1)
        return [seed, *sorted(neighbors)]
    if scope != "factor":
        raise ValueError("Unknown parameter selection scope.")
    if type(axis) is not int or not 0 <= axis < pg.dimension():
        raise ValueError("Choose a node in this network for the factor.")

    # DSGRN stores all logic digits first, then all order digits. Clear the
    # selected node's two digits and vary just those in ascending ID order.
    logic, order = pg.logicsize(axis), pg.ordersize(axis)
    check_size(logic * order)
    logic_step = prod(pg.logicsize(d) for d in range(axis))
    order_step = pg.fixedordersize() * prod(pg.ordersize(d) for d in range(axis))
    base = seed - (seed // logic_step % logic) * logic_step
    base -= (seed // order_step % order) * order_step
    return [base + j * order_step + k * logic_step for j in range(order) for k in range(logic)]


def describe_parameter(pg, i: int) -> dict:
    """Return the native parameter description as plain JSON fields."""
    _check_id(pg, i)
    p = pg.parameter(i)
    inequalities = json.loads(p.inequalities())["inequalities"].split(" && ")
    return {
        "id": i,
        "orders": p.partialorders(),
        "named": p.partialorders("T"),
        "inequalities": inequalities,
        "code": p.stringify(),
        "hex": [x.hex() for x in p.logic()],
        "neighbors": sorted(pg.adjacencies(i, "codim1")),
    }
