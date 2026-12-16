import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'error',
  build: { lib: { entry: 'src/cubeSceneGeometry.ts', formats: ['es'] }, write: false },
})
const source = Buffer.from(bundle.output[0].code).toString('base64')
const { arrowPaths, boundary, boxes, center, faces, initial, pick, projection, transitions } =
  await import('data:text/javascript;base64,' + source)

const axes = [0, 1, 2]
const cells = [
  { id: 7, coords: [1, 1, 1], morse: 0 },
  { id: 1, coords: [2, 1, 1], morse: 1 },
  { id: 4, coords: [3, 1, 1], morse: null },
  { id: 6, coords: [3, 2, 2], morse: 2 },
]
const view = camera => projection({ ...initial, ...camera }, 450, 350, [5, 5, 5], false)
const color = () => '#214a73'

test('cropping preserves the threshold parity and original full-coordinate indices', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(boundary), [0, 1, 3, 4, 6, 7])
  assert.equal(view().low, 1)
  assert.deepEqual(view().high, [6, 6, 6])
  const model = boxes(cells, [2, 0, 1])
  assert.deepEqual(model.map(b => b.cell.id), [7, 1, 6])
  assert.deepEqual(model[1].middle, [center(1), center(2), center(1)])
  const length = b => b.corners[7][1] - b.corners[0][1]
  assert.ok(Math.abs(length(model[0]) - 2 * length(model[1])) < 1e-12)
})

test('rays pick the nearest occupied box and prefer selected sets behind faint cells', () => {
  const model = boxes(cells, axes)
  for (const [yaw, selected, id] of [[0, null, 1], [Math.PI, null, 7], [0, 0, 7]]) {
    const camera = view({ yaw, pitch: 0, dx: -12, dy: 9, zoom: 1.4 })
    const { x, y } = camera.project(model[0].middle)
    const mesh = faces(model, camera, selected, color)
    assert.equal(pick(mesh, x, y).id, id)
    assert.equal(pick(mesh, -500, 2), null)
  }
})

test('single and reciprocal arrows cross shared faces, while diagonals connect actual centers', () => {
  const arrows = transitions(cells, [[7, 1], [1, 7], [1, 4], [7, 7], [7, 6], [7, 1234]], axes)
  assert.equal(arrows.length, 4)
  assert.equal(arrows[0].double, true)
  assert.deepEqual(arrows[0].point, [boundary(2), center(1), center(1)])
  assert.deepEqual(arrows[1].point, [boundary(3), center(1), center(1)])
  assert.deepEqual(arrows[3].point, [3.5, 2.75, 2.75])
  assert.deepEqual(arrows[3].delta, [3, 1.5, 1.5])
  for (const camera of [view(), view({ yaw: 0, pitch: 0 })]) {
    const layers = arrowPaths(arrows, camera, null)
    for (const kind of ['single', 'double', 'loop']) {
      const path = layers.map(layer => layer[kind]).join('')
      assert.match(path, /^M/)
      assert.doesNotMatch(path, /NaN|Infinity/)
    }
    assert.ok(arrowPaths(arrows, camera, 2).every(layer => layer.double === ''))
  }
})

test('projected memberships share a bin and encode multiplicity independently', () => {
  const members = [cells[0], { ...cells[0], id: 9, morse: 1 }]
  const model = boxes(members, axes, new Map([[7, 4], [9, 1]]))
  assert.deepEqual(model.map(b => b.middle[0]), [1.5, 2.5])
  const mesh = faces(model, view(), null, color)
  assert.ok(mesh.find(f => f.cell.id === 7).opacity > mesh.find(f => f.cell.id === 9).opacity)
})
