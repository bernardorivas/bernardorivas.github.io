import json

import pytest

from api import networks
from api.networks import describe_parameter, essential_ids, inspect_network, parse_network, select_ids

from . import EMT

MIXED = "X : (X)(~Y)\nY : (X)(Y)"


@pytest.mark.parametrize(
    "spec",
    [
        None,
        "",
        " ",
        "/tmp/network.txt",
        "X : Y",
        "X : X\n X : X",
        "X : (X)(~X)",
        "X : (X",
        "X : X)",
        "X : ()",
        "X : X +",
        "X : +X",
        "X : ~",
        "X : ~~X",
        "X : X :",
        "X : X : BB",
        "X : X : EE",
        "X : X : BEB",
        "X : X : B : E",
        "X : X : Z",
        "X : X : E : E",
        "X = X",
        "X : X * X",
        "X : X\x00",
        "X Y : X",
        "X : X\n.X : X",
        "A" * 65 + " :",
        "X:" + " " * 16384,
        "X : X Y Z A B C\nY :\nZ :\nA :\nB :\nC :",  # No six-input table.
        "X : X Y Z A B C : B\nY :\nZ :\nA :\nB :\nC :",  # No six-input Boolean table.
        "\n".join(f"X{i} : X0 X1 X2 X3 X4 :B" for i in range(5)),  # Too many Boolean parameters.
        "\n".join(f"X{i} : X0 X1 X2 X3" for i in range(4)),  # Product overflows uint64.
        "\n".join(f"X{i} :" for i in range(15)),  # Grid exceeds exact JSON range.
    ],
)
def test_rejected_before_native_parser(spec, monkeypatch):
    def unexpected(*args, **kwargs):
        pytest.fail("Unsafe specification reached the native parser")

    monkeypatch.setattr(networks.D, "Network", unexpected)
    with pytest.raises(ValueError):
        inspect_network(spec)


def test_logic_sums_and_implicit_products():
    rest = " : E\r\nY : X_1\r\nZ : Y"
    grouped, info = parse_network("X_1 : (X_1+Y)(~Z)" + rest)
    plain, _ = parse_network("X_1 : X_1 + Y ~ Z" + rest)
    assert info["names"] == ["X_1", "Y", "Z"]
    assert [f["essential"] for f in info["factors"]] == [True, False, False]
    assert grouped.network().logic(0) == plain.network().logic(0) == [[2], [0, 1]]
    assert not grouped.network().interaction(2, 0)
    assert grouped.size() == plain.size()
    assert json.loads(json.dumps(info)) == info


@pytest.mark.parametrize(
    "suffix,logic,edges",
    [
        ("", 20, 5600),
        (":E", 7, 504),
        (" : B", 6, 144),
        (":B", 6, 144),
        (":BE", 2, 16),
        (" : EB", 2, 16),
        (": E B", 2, 16),
    ],
)
def test_independent_boolean_and_essential_flags(suffix, logic, edges):
    spec = "\n".join(line + suffix for line in MIXED.splitlines())
    pg, info = parse_network(spec)
    assert info["spec"] == spec
    assert info["size"] == pg.size() == (logic * 2) ** 2
    assert sum(len(pg.adjacencies(i, "codim1")) for i in range(pg.size())) == 2 * edges
    for i, factor in enumerate(info["factors"]):
        assert factor["logic"] == pg.logicsize(i) == logic
        assert factor["order"] == pg.ordersize(i) == 2
        assert factor["essential"] == pg.network().essential(i) == ("E" in suffix)
        assert factor.get("boolean", False) == (pg.network().parameter_type(i) == "B") == ("B" in suffix)


def test_boolean_tables_ignore_partition_and_preserve_other_node_flags():
    pg, info = parse_network("X:(X+~Y):B\nY:(X)(Y):E")
    assert pg.factorgraph(0) == ["00", "C0", "CC", "F0", "FC", "FF"]
    assert info["factors"] == [
        {"name": "X", "logic": 6, "order": 2, "essential": False, "boolean": True},
        {"name": "Y", "logic": 7, "order": 2, "essential": True},
    ]
    assert pg.size() == 168
    assert len(select_ids(pg, "factor", 0, [], 0, 12)) == 12
    with pytest.raises(ValueError, match="limit"):
        select_ids(pg, "factor", 0, [], 0, 11)


@pytest.mark.parametrize(
    "spec,count",
    [
        (MIXED, 196),
        ("X:(X)(~Y):B\nY:(X)(Y):B", 16),
        ("X:(X)(~Y):EB\nY:(X)(Y):B", 16),
        ("X:(X)(~Y):E\nY:(X)(Y):B", 56),
        ("A:\nB:A", 2),
        ("A::B\nB:A\nC:A:E", 4),
    ],
)
def test_essential_membership_matches_native_embedding(spec, count):
    pg, _ = parse_network(spec)
    expected = set(networks.D.essential_parameters(pg))
    assert len(expected) == count
    assert essential_ids(pg, list(range(pg.size()))) == expected
    ids = [pg.size() - 1, min(expected), 0]
    assert essential_ids(pg, ids) == expected.intersection(ids)


def test_basal_node_and_terminal_dummy_threshold():
    pg, info = parse_network("A :\nB : A")
    assert (info["boxes"], info["topCells"], info["cells"]) == (4, 36, 144)
    detail = describe_parameter(pg, 0)
    assert "T[B->]" in detail["named"]
    assert "0 < B[A]" in detail["inequalities"]


def test_essential_emt_and_bounded_selection():
    pg, info = parse_network(EMT)
    assert info["dimension"] == 6
    assert info["size"] == pg.size() == 21_563_136
    assert essential_ids(pg, [0, 5_390_784]) == {0, 5_390_784}
    assert (info["boxes"], info["topCells"], info["cells"]) == (576, 230400, 14745600)
    assert info["factors"][1] == {"name": "Zeb1", "logic": 382, "order": 6, "essential": True}
    assert select_ids(pg, "single", pg.size() - 1, [], 0, 1) == [pg.size() - 1]
    assert select_ids(pg, "factor", 0, [], 0, 2) == [0, 1]
    for scope in ("all", "neighbors", "factor"):
        with pytest.raises(ValueError, match="limit"):
            select_ids(pg, scope, 0, [], 1, 2)


def test_description_and_neighborhood_preserve_codimension():
    pg, _ = parse_network(MIXED)
    i = 1307
    p = pg.parameter(i)
    detail = describe_parameter(pg, i)
    assert detail["id"] == i
    assert detail["orders"] == p.partialorders()
    assert detail["named"] == p.partialorders("T")
    assert detail["code"] == p.stringify()
    assert detail["hex"] == [row[1][2] for row in json.loads(detail["code"])]
    assert " && ".join(detail["inequalities"]) == json.loads(p.inequalities())["inequalities"]
    assert detail["neighbors"] == sorted(pg.adjacencies(i, "codim1"))
    assert detail["neighbors"] != pg.adjacencies(i, "pre")
    assert select_ids(pg, "neighbors", i, [], 0, 10) == [i, *detail["neighbors"]]
    assert json.loads(json.dumps(detail)) == detail


@pytest.mark.parametrize("axis", [0, 1])
def test_factor_varies_both_digits_only_for_selected_node(axis):
    pg, _ = parse_network(MIXED)

    def fixed(i):
        p = pg.parameter(i)
        return p.logic()[1 - axis].hex(), p.order()[1 - axis].index()

    selected = select_ids(pg, "factor", 1543, [], axis, 40)
    other = fixed(1543)
    assert len(selected) == 40
    assert selected == [i for i in range(pg.size()) if fixed(i) == other]


def test_scope_bounds_and_duplicate_subset_ids():
    pg, _ = parse_network("X : ~Y\nY : ~X")
    assert select_ids(pg, "all", 0, [], 0, 9) == list(range(9))
    assert select_ids(pg, "subset", 0, [8, 4, 8], 0, 2) == [8, 4]
    for i in (-1, 9, 1.5, True, "1"):
        with pytest.raises(ValueError):
            describe_parameter(pg, i)
        with pytest.raises(ValueError):
            select_ids(pg, "subset", 0, [i], 0, 9)
    for scope, ids, axis in [
        ("subset", [], 0),
        ("subset", [4, 5], 0),
        ("factor", [], 2),
        ("factor", [], -1),
        ("unknown", [], 0),
    ]:
        with pytest.raises(ValueError):
            select_ids(pg, scope, 0, ids, axis, 1)
