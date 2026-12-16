import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'error',
  build: { lib: { entry: 'src/fieldCuts.ts', formats: ['es'] }, write: false },
})
const source = Buffer.from(bundle.output[0].code).toString('base64')
const { section, induced } = await import('data:text/javascript;base64,' + source)
const example = slug => JSON.parse(gunzipSync(Buffer.from(readFileSync('examples/' + slug + '.b64', 'utf8'), 'base64')))
const emt = example('emt-6d').details
const sortEdges = edges => edges.toSorted(([a, b], [c, d]) => a - c || b - d)

test('each compact EMT volume reproduces every native ID, grade, set and edge of the explicit plane', () => {
  for (const { field, morse } of Object.values(emt)) {
    const cut = section(field, morse, field.axes, field.fixed, true)
    assert.deepEqual(cut.cells, field.cells)
    assert.deepEqual(sortEdges(cut.edges), field.edges)
  }
})

test('three-axis sections agree with native compute_slice, including simultaneous coordinate changes', () => {
  for (const [index, { field, morse }] of Object.entries(emt)) {
    const axes = [1, 2, 5], fixed = [3, 1, 1, 1, 1, 1]
    const cube = section(field, morse, axes, fixed, true)
    assert.equal(cube.cells.length, 405)
    assert.equal(cube.edges.length, 1102)
    const coords = new Map(cube.cells.map(c => [c.id, c.coords]))
    assert.equal(cube.edges.filter(([a, b]) => axes.filter(k => coords.get(a)[k] !== coords.get(b)[k]).length > 1).length, 12)
    const cropped = section(field, morse, axes, fixed, false)
    assert.equal(cropped.cells.length, 147)
    assert.equal(cropped.edges.length, 380)
    assert.deepEqual(cropped, induced(cube, v => v.every((x, k) => x > 0 && x < field.shape[k] - 1)))
    const other = section(field, morse, [4, 0, 3], [1, 4, 1, 2, 3, 1], false)
    assert.equal(other.cells.length, 75)
    assert.equal(other.edges.length, index === '0' ? 178 : 186)
    const hidden = section(field, morse, axes, [0, 1, 1, 1, 1, 1], false)
    assert.deepEqual(hidden, { cells: [], edges: [] })
  }
})

test('clipping in either direction leaves exactly the induced subgraph', () => {
  const { field, morse } = example('repressilator').details[13]
  for (const side of ['above', 'below']) {
    const cut = section(field, morse, [2, 0, 1], field.fixed, false, { axis: 2, value: 2, side })
    const expected = induced(field, v => v.every(n => n > 0 && n < 4) && (side === 'above' ? v[2] >= 2 : v[2] <= 2))
    assert.deepEqual(cut, expected)
    assert.equal(cut.cells.length, 18)
  }
})
