import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'error',
  build: { lib: { entry: 'src/fieldGeometry.ts', formats: ['es'] }, write: false },
})
const source = Buffer.from(bundle.output[0].code).toString('base64')
const { nativeId, supportCells, projectSupport, bestSlice } = await import('data:text/javascript;base64,' + source)

const cell = (morse, ...coords) => ({ coords, morse })

test('PyCHomP top-cell identifiers include lower-dimensional cells and right fringes', () => {
  assert.equal(nativeId([4, 2], [7, 7]), 212)
  assert.equal(nativeId([0, 1, 2], [5, 3, 7]), 1398)
  assert.equal(nativeId([1, 2, 3, 4, 5, 1], [5, 9, 9, 7, 7, 5]), 14580193)
  const field = { sliced: true, shape: [5, 3, 7], cells: [] }
  const vertices = [
    { id: 0, grade: 34, support: [1343, 1344, 1403, 1518, 1536] },
    { id: 2, grade: 11, support: [1398] },
  ]
  const expected = [
    { id: 1344, grade: 34, coords: [0, 0, 0], morse: 0 },
    { id: 1398, grade: 11, coords: [0, 1, 2], morse: 2 },
  ]
  assert.deepEqual(supportCells(field, { vertices }), expected)
  assert.deepEqual(supportCells(field), [])
  assert.deepEqual(supportCells({ sliced: false, cells: [...expected, cell(null, 1, 1, 1)] }), expected)
})

test('projection counts every eligible cell and retains an actual full-dimensional coordinate', () => {
  const cells = [
    cell(0, 1, 2, 1), cell(1, 1, 2, 2), cell(1, 1, 2, 3), cell(null, 1, 2, 4),
    cell(0, 1, 2, 4), cell(1, 0, 3, 1), cell(1, 2, 3, 2),
  ]
  const project = (boundary, selected) => projectSupport(cells, [1, 0], [5, 5, 5], boundary, selected)
  assert.deepEqual(project(false, null), [
    { coords: [1, 2, 1], counts: new Map([[0, 1], [1, 2]]), total: 3 },
    { coords: [2, 3, 2], counts: new Map([[1, 1]]), total: 1 },
  ])
  assert.deepEqual(project(true, 0), [{ coords: [1, 2, 1], counts: new Map([[0, 2]]), total: 2 }])
  assert.equal(project(true, null).length, 3)
})

test('best cut counts distinct sets or selected support and breaks ties deterministically', () => {
  const shape = [7, 7, 7]
  const cells = [
    cell(0, 1, 1, 3), cell(0, 4, 1, 3), cell(0, 1, 5, 3),
    cell(1, 5, 3, 3), cell(2, 3, 3, 3), cell(3, 0, 1, 3),
  ]
  const expected = { axes: [0, 1], fixed: [3, 3, 3], score: 3 }
  assert.deepEqual(bestSlice(cells, shape, 2, false, 'sets', null, null), expected)
  assert.deepEqual(bestSlice(cells, shape, 2, true, 'support', 0, null), expected)
  assert.equal(bestSlice(cells, shape, 2, true, 'sets', null, null).score, 4)
  assert.equal(bestSlice(cells, shape, 2, true, 'support', null, null), null)
  const tied = [cell(0, 1, 1, 4), cell(0, 3, 3, 1)]
  const first = { axes: [0, 1], fixed: [3, 3, 1], score: 1 }
  assert.deepEqual(bestSlice(tied, shape, 2, true, 'support', 0, null), first)
  assert.deepEqual(bestSlice(tied.reverse(), shape, 2, true, 'support', 0, null), first)
})

test('separation maximizes the closest Manhattan pair and needs both sets in the same cut', () => {
  const a = cell(0, 1, 1, 2), b = cell(1, 4, 4, 4)
  const score = cells => bestSlice(cells, [7, 7, 7], 2, true, 'separation', 0, 1)
  assert.equal(score([a, b]), null)
  const cells = [a, cell(0, 5, 5, 2), cell(1, 4, 5, 2), cell(0, 2, 2, 4), b]
  assert.deepEqual(score(cells), { axes: [0, 1], fixed: [3, 3, 4], score: 4 })
})

test('dense two- and three-dimensional cuts use the same exact grid metric', () => {
  const dense = []
  for (let z = 0; z < 5; z++) for (let y = 0; y < 5; y++) for (const x of [0, 1, 3, 4]) {
    dense.push(cell(x < 2 ? 0 : 1, x, y, z))
  }
  for (const width of [2, 3]) {
    assert.equal(bestSlice(dense, [5, 5, 5], width, true, 'separation', 0, 1).score, 2)
  }
})

test('complete and compact fields agree on loops, opposing arrows, diagonal edges and hidden boundaries', () => {
  const shape = [5, 5, 5]
  const points = [[1, 1, 2], [2, 1, 2], [2, 2, 2], [2, 2, 3], [0, 1, 2], [1, 0, 2]]
  const cells = points.map((coords, id) => ({ id, coords, morse: null }))
  const edges = [[0, 0], [0, 1], [1, 0], [1, 2], [0, 2], [2, 3], [3, 0], [0, 4], [4, 0], [4, 5], [5, 0]]
  const complete = { shape, cells, edges, sliced: false }
  const masks = Array(125).fill(0)
  Object.assign(masks, { 56: 67, 57: 9, 62: 32, 55: 2, 51: 8 })
  const extra = [[56, 62], [87, 56], [55, 51]]
  const compact = { shape, cells: [], edges: [], sliced: true, volume: { grades: Array(125).fill(0), masks, extra } }
  const score = (field, width, boundary) => bestSlice([], shape, width, boundary, 'transitions', null, null, field)
  for (const field of [complete, compact]) {
    assert.deepEqual(score(field, 2, false), { axes: [0, 1], fixed: [2, 2, 2], score: 5 })
    assert.equal(score(field, 2, true).score, 9)
    assert.equal(score(field, 3, false).score, 7)
    assert.equal(score(field, 3, true).score, 11)
  }
  assert.equal(score({ ...complete, sliced: true }, 2, false), null)
})

test('the work limit is distinct from an empty induced transition graph', () => {
  let limited = 0
  const score = (shape, masks) => bestSlice([], shape, 3, true, 'transitions', null, null,
    { sliced: true, shape, volume: { masks } }, () => { limited++ })
  assert.equal(score([3, 3, 3], Array(27).fill(0)), null)
  assert.equal(limited, 0)
  assert.equal(score(Array(8).fill(5), Array(5 ** 8)), null)
  assert.equal(limited, 1)
})
