"""Native regression cases for the pinned faster-dsgrn implementations."""

from collections import Counter

import DSGRN as D
import pychomp
import pytest

from . import EMT

MIXED = "X : (X)(~Y)\nY : (X)(Y)"


def parameter_graph(spec):
    return D.ParameterGraph(D.Network(spec, edge_blowup="none"))


def diagram(pg, index):
    return D.Blowup.ConleyMorseGraph(pg.parameter(index), level=3, legacy=False, prune_grad=True)


def test_full_mixed_2():
    pg = parameter_graph(MIXED)
    assert pg.size() == 1600
    rows = [set(pg.adjacencies(i, "codim1")) for i in range(pg.size())]
    assert all(i != j and i in rows[j] for i, row in enumerate(rows) for j in row)
    assert sum(map(len, rows)) == 2 * 5600
    sizes = Counter(len(diagram(pg, i)[0].vertices()) for i in range(pg.size()))
    assert sizes == {1: 640, 2: 144, 3: 564, 4: 40, 5: 60, 7: 60, 8: 8, 9: 80, 10: 4}


def test_mixed_2_rook_field_and_connection_matrix():
    pg = parameter_graph(MIXED)
    graph, stg, grading = diagram(pg, 26)
    ranks = pychomp.ConnectionMatrix(grading).count()
    assert ranks == {10: [0, 1, 0], 0: [1, 0, 0], 4: [1, 0, 0]}
    assert set(graph.vertices()) == set(ranks)
    grid = stg.cubical_complex
    for cell in grid:
        for top in grid.topstar(cell):
            assert stg.rook_field(cell, top) == [stg.rook_field_component(cell, top, k) for k in range(2)]


@pytest.mark.parametrize("index,vertices,arrows", [(0, 4, 3), (5390784, 5, 6)])
def test_emt_parameter(index, vertices, arrows):
    pg = parameter_graph(EMT)
    assert pg.size() == 21563136
    assert 5390784 in pg.adjacencies(0, "codim1")
    graph, stg, _ = diagram(pg, index)
    assert stg.complex().size(6) == 230400
    assert (len(graph.vertices()), len(graph.edges())) == (vertices, arrows)


@pytest.mark.parametrize("spec,indices,betti", [(MIXED, [26, 426], [3, 0]), (EMT, [0, 5390784], [4, 0])])
def test_sheaf_edge(spec, indices, betti):
    sheaves = pytest.importorskip("DSGRN_sheaves")
    pg = parameter_graph(spec)
    pc, maps = sheaves.build_parameter_complex(pg, indices, dim=1, level=3)
    left, right = [sheaves.top_cech_cell(pg, i, 1) for i in indices]
    face = left.join([right], dim=0)
    assert pc.adjacencies(face) == {left, right}
    sheaf = sheaves.clean_stalks(sheaves.attractor_sheaf(pc, maps, prune_grad="some"))
    assert list(sheaves.betti_numbers(sheaf)) == betti
    if spec == MIXED:
        j = sheaf.stalk(face).index(frozenset({202, 203, 204}))
        for endpoint, expected in [(left, 202), (right, 204)]:
            column = sheaf.restriction(face, endpoint)[:, j]
            assert [sorted(s) for s, bit in zip(sheaf.stalk(endpoint), column) if bit] == [[expected]]
    else:
        j, = [i for i, cells in enumerate(sheaf.stalk(face)) if len(cells) == 7324]
        for endpoint, expected in [(left, [3]), (right, [3, 4])]:
            graph, _ = D.Blowup.ConleyMorseGraphFromSTG(maps[endpoint], prune_grad=True)
            ids = [graph.vertex_label(g)[0] for g in sheaf.morse_grades[endpoint]]
            column = sheaf.restriction(face, endpoint)[:, j]
            assert sorted(i for i, bit in zip(ids, column) if bit) == expected
