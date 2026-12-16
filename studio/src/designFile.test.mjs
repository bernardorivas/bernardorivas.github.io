import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'error',
  build: { lib: { entry: 'src/designFile.ts', formats: ['es'] }, write: false },
})
const source = Buffer.from(bundle.output[0].code).toString('base64')
const { readDesignFile } = await import('data:text/javascript;base64,' + source)
const read = data => readDesignFile(new File([JSON.stringify(data)], 'example.JSON'))
const spec = 'X : (X)(~Y) : E\nY : X + Y'
const graph = { nodes: [{ id: 4, neighbors: [] }], edges: 0 }
const signed = {
  nodes: [{ id: 'X' }, { id: 'Y' }],
  links: [
    { source: 'X', target: 'Y', type: 1 }, { source: 'X', target: 'X', type: 1 },
    { source: 'Y', target: 'X', type: -1 },
  ],
}

test('plain text, built-in examples, nested specifications and custom positions', async () => {
  for (const name of ['example.txt', 'example.dsgrn']) {
    const file = new File([spec.replace('\n', '\r\n')], name)
    assert.deepEqual((await readDesignFile(file)).design, { name: 'example', spec, positions: {} })
  }
  for (const design of JSON.parse(await readFile(new URL('./examples.json', import.meta.url), 'utf8')))
    assert.deepEqual((await read(design)).design, { ...design, positions: {} })
  for (const input of [{ spec }, { info: { spec } }, { network: { spec } }, { config: { spec } }])
    assert.equal((await read(input)).design.spec, spec)
  const positions = { X: { x: -1, y: 5.5, title: 'ignored' }, Y: { x: '1', y: 0 }, Z: { x: 1, y: 2 } }
  assert.deepEqual((await read({ name: 'A', spec, positions })).design,
    { name: 'A', spec, positions: { X: { x: -1, y: 5.5 } } })
})

test('the user can choose between an exact network and its Studio summary', async () => {
  const result = await read({ ...graph, config: { name: 'Saved run', spec } })
  assert.equal(result.design.name, 'Saved run')
  assert.equal(result.design.spec, spec)
  assert.equal(result.archive.nodes[0].id, 4)
  assert.equal(result.topology, false)
  assert.equal((await read(graph)).design, null)
})

test('preserve essential and Boolean syntax on JSON import', async () => {
  for (const flag of ['B', ' E', ' B', 'BE', ' E B', ' EB']) {
    const spec = 'X : (X)(~Y) :' + flag + '\nY : (X)(Y)'
    assert.equal((await read({ spec })).design.spec, spec)
  }
  for (const flag of ['BB', 'EE', 'C', 'B:E']) await assert.rejects(read({ spec: 'X : ~X :' + flag }))
})

test('legacy signed links require confirmation even without graph data', async () => {
  for (const input of [signed, { network: signed }]) {
    const result = await read(input)
    assert.equal(result.topology, true)
    assert.equal(result.design.spec, 'X : (X)(~Y)\nY : X')
  }
  const db = await read({ network: signed, parameter_graph: { nodes: [{ id: 7 }], links: [] } })
  assert.equal(db.topology, true)
  assert.equal(db.archive.nodes[0].id, 7)
  for (const type of [true, 0, '1', null])
    await assert.rejects(read({ ...signed, links: [{ ...signed.links[0], type }] }))
  await assert.rejects(read({ ...signed, links: [...signed.links, signed.links[0]] }))
})

test('reject oversized files before reading, invalid formats, malformed specs and excessive graphs', async () => {
  let reads = 0
  const file = { name: 'large.json', size: 16 * 1024 ** 2 + 1, text: () => { reads++ } }
  await assert.rejects(readDesignFile(file), /16 MiB/)
  assert.equal(reads, 0)
  await assert.rejects(readDesignFile(new File([spec], 'x.html')))
  await assert.rejects(readDesignFile(new File(['{'], 'x.json')))
  const names = Array.from({ length: 65 }, (_, i) => 'N' + i)
  const dense = names.slice(0, 23)
  for (const spec of ['X : ~Y', 'X : (X', 'X : ~X +', 'X : \u00e9', 'X : X\nX :', 'X : X : D', 'X : X X',
    '<svg/>', 'X :' + ' '.repeat(16384), names.map(s => s + ' :').join('\n'),
    dense.map(s => s + ' : ' + dense.join(' ')).join('\n')])
    await assert.rejects(read({ spec }))
})
