import { readArchive } from './Archive'
import type { Design } from './network'

const namePattern = /^[A-Za-z0-9][A-Za-z0-9_]{0,63}$/
const maxNodes = 64
const maxEdges = 512

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}

// Studio's interactive parser tolerates unfinished edits. Reject malformed imports
// before it can drop a row or change the meaning of a factor on the canvas.
function network(spec: unknown, name: string, raw: unknown): Design {
  check(typeof spec === 'string' && spec.length <= 16_384 && !/[^\t\n\r -~]/.test(spec),
    'Use a network with at most 16,384 printable ASCII characters and whitespace.')
  const text = spec.replace(/\r\n?/g, '\n').trim()
  const nodes = new Set<string>(), sources = new Set<string>()
  let edges = 0
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const parts = line.split(':').map(s => s.trim())
    const [target, logic, flag] = parts
    check(namePattern.test(target) && (parts.length === 2 ||
      (parts.length === 3 && /^(E|B|EB|BE)$/.test(flag.replace(/[ \t]/g, '')))),
      'Use one node per line with optional : E, : B or : BE.')
    check(!nodes.has(target), 'Each node needs a unique name.')
    nodes.add(target)
    check(nodes.size <= maxNodes, 'The editor can import up to 64 nodes.')
    const inputs = new Set<string>()
    let depth = 0, last = ''
    for (const token of logic.match(/[a-zA-Z0-9_]+|[^ \t]/g) ?? []) {
      if (token === '(' && last !== '~') depth++
      else if (token === ')' && depth > 0 && last === 'value') depth--
      else if ((token === '~' && last !== '~') || (token === '+' && last === 'value')) {
        last = token
        continue
      } else {
        check(namePattern.test(token), 'Check the input names, signs and parentheses.')
        check(!inputs.has(token), 'Each source can regulate a given node only once.')
        inputs.add(token)
        sources.add(token)
        check(++edges <= maxEdges, 'The editor can import up to 512 interactions.')
      }
      last = token === '(' ? '(' : 'value'
    }
    check(depth === 0 && (!last || last === 'value'), 'Check the network for incomplete expressions.')
  }
  check(nodes.size, 'This network is empty.')
  for (const source of sources) check(nodes.has(source), 'Declare each input on its own network line.')
  const positions: Design['positions'] = {}
  if (record(raw)) for (const node of nodes) {
    const point = raw[node]
    if (!record(point)) continue
    const { x, y } = point
    if (typeof x === 'number' && typeof y === 'number' && Math.abs(x) <= 1e6 && Math.abs(y) <= 1e6)
      positions[node] = { x, y }
  }
  return { name, spec: text, positions }
}

function signedSpec(graph: Record<string, unknown>) {
  check(Array.isArray(graph.nodes) && graph.nodes.length <= maxNodes, 'Expected at most 64 network nodes.')
  check(Array.isArray(graph.links) && graph.links.length <= maxEdges, 'Expected at most 512 network links.')
  const inputs = new Map<string, string[]>()
  for (const node of graph.nodes) {
    check(record(node) && typeof node.id === 'string' && namePattern.test(node.id) && !inputs.has(node.id),
      'Each signed network node needs a unique DSGRN name.')
    inputs.set(node.id, [])
  }
  for (const link of graph.links) {
    check(record(link) && typeof link.source === 'string' && typeof link.target === 'string' &&
      inputs.has(link.source) && inputs.has(link.target) && (link.type === 1 || link.type === -1),
      'Each link must join named nodes and have type 1 or -1.')
    inputs.get(link.target)!.push((link.type === -1 ? '~' : '') + link.source)
  }
  return Array.from(inputs, ([target, factors]) =>
    target + ' : ' + (factors.length <= 1 ? factors.join('') : factors.map(f => '(' + f + ')').join('')),
  ).join('\n')
}

function readDesign(data: Record<string, unknown>, fallback: string) {
  const source = [data, data.config, record(data.job) && data.job.config, data.info,
    record(data.result) && data.result.info, data.network].find(v => record(v) && 'spec' in v)
  const signed = record(data.network) ? data.network : data
  const topology = !source && 'nodes' in signed && 'links' in signed
  if (!record(source) && !topology) return { design: null, topology: false }
  const model = record(source) ? source : signed
  const label = model.name ?? data.name
  const name = ((typeof label === 'string' && label.trim()) || fallback || 'Network').slice(0, 96)
  const design = network(topology ? signedSpec(model) : model.spec, name, model.positions ?? data.positions)
  return { design, topology }
}

export async function readDesignFile(file: Pick<File, 'name' | 'size' | 'text'>) {
  check(/\.(txt|dsgrn|json)$/i.test(file.name), 'Choose a .txt, .dsgrn or .json file.')
  check(file.size <= 16 * 1024 ** 2, 'Choose a file no larger than 16 MiB.')
  const text = await file.text()
  const fallback = file.name.replace(/\.[^.]+$/, '')
  let data: unknown = { spec: text }
  if (/\.json$/i.test(file.name)) {
    try {
      data = JSON.parse(text)
    } catch {
      throw Error('This file contains invalid JSON.')
    }
  }
  check(record(data), 'Expected a network or parameter graph.')
  const archive = readArchive(data)
  const { design, topology } = readDesign(data, fallback)
  const sample = record(data.Parameter) ? data.Parameter : record(data.values) ? data.values :
    Object.keys(data).some(k => /^[LUTB]\[/.test(k)) ? data : undefined
  check(archive || design || sample, 'Choose a network, a Studio run summary, a named sample or a DSGRN database.')
  if (sample) check(Object.keys(sample).length <= 512 && JSON.stringify(sample).length <= 65536,
    'Choose a single sample up to 64 KiB.')
  return { name: file.name, archive, design, topology, sample }
}
