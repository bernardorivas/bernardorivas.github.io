import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'error',
  build: { lib: { entry: 'src/Archive.tsx', formats: ['es'] }, write: false },
})
const source = Buffer.from(bundle.output[0].code).toString('base64')
const { readArchive } = await import('data:text/javascript;base64,' + source)

function legacy() {
  return {
    parameter_graph: {
      nodes: [{ id: 433, inequalities: ['Rb : (p0, p1, p2, t0, p3)'] }, { id: 133 }],
      links: [{ source: 433, target: 133 }],
    },
    dynamics_database: [{ parameter: 433, morse_graph: [{ node: 0, label: '1 : (1, 0, 0, 0)' }] }],
  }
}

test('a standalone network or parameter detail has no parameter graph', () => {
  for (const data of [null, { spec: 'X : ~X' }, { nodes: [{ id: 'X' }], links: [] }, { id: 133, neighbors: [433] }])
    assert.equal(readArchive(data), null)
})

test('DSGRN indices are distinct from the text of Morse labels', () => {
  const data = legacy()
  const archive = readArchive(data)
  assert.equal(archive.edges, 1)
  assert.deepEqual(archive.nodes, [{ id: 433, neighbors: [133] }, { id: 133, neighbors: [433] }])
  assert.deepEqual(archive.inequalities.get(433), data.parameter_graph.nodes[0].inequalities)
  assert.deepEqual(archive.labels.get(433), [{ node: 0, label: '1 : (1, 0, 0, 0)' }])
})

test('Studio summaries and nested reports retain counts but omit all active content', () => {
  const nodes = [{ id: 0, neighbors: [11], sinks: 0, region: 1, kind: 2, sets: 3 }, { id: 11, neighbors: [0] }]
  const result = { nodes: nodes.map(node => ({ ...node, svg: '<svg/>' })), edges: 1 }
  assert.deepEqual(readArchive(result).nodes, nodes)
  assert.deepEqual(readArchive({ result, details: {} }).nodes, nodes)
})

test('malformed graph data is rejected before layout', () => {
  for (const id of [true, '1', -1, 1.1, Number.MAX_SAFE_INTEGER + 1, null])
    assert.throws(() => readArchive({ nodes: [{ id, neighbors: [] }] }))
  for (const data of [
    { nodes: [{ id: 0, neighbors: [1] }, { id: 1, neighbors: [] }] },
    { nodes: [{ id: 0, neighbors: [1] }] },
    { nodes: [{ id: 0, neighbors: [0] }] },
    { nodes: [{ id: 0, neighbors: [] }], edges: 3 },
    { nodes: [{ id: 1, neighbors: [] }], info: { size: 1 } },
    { nodes: Array(20_001).fill({ id: 0, neighbors: [] }) },
    { parameter_graph: { nodes: [{ id: 0 }], links: Array(150_001).fill(null) } },
  ]) assert.throws(() => readArchive(data))
  for (const mutate of [
    d => { d.parameter_graph.nodes[0].id = 133 },
    d => { d.parameter_graph.nodes[0].inequalities = [{}] },
    d => { d.parameter_graph.links.push({ source: 133, target: 433 }) },
    d => { d.parameter_graph.links[0].source = 999 },
    d => { d.dynamics_database[0].parameter = 999 },
    d => { d.dynamics_database[0].morse_graph[0].label = [] },
  ]) {
    const data = legacy()
    mutate(data)
    assert.throws(() => readArchive(data))
  }
})
