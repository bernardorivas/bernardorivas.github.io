import { useState } from 'react'
import { ChevronLeft, ChevronRight, Network } from 'lucide-react'
import ParameterGraph from './ParameterGraph'
import { number } from './types'
import type { SummaryNode } from './types'
import './Archive.css'

export type Archive = {
  nodes: SummaryNode[]
  edges: number
  source: 'DSGRN database' | 'Studio run summary'
  inequalities: Map<number, string[]>
  labels: Map<number, { node: number; label: string }[]>
}

const maxNodes = 20_000
const maxEdges = 150_000

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function check(ok: unknown, message = 'Invalid parameter graph in this file.'): asserts ok {
  if (!ok) throw Error(message)
}

function integer(value: unknown) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, 'Expected a nonnegative integer ID or count.')
  return value
}

// Project only the saved graph and plain text. Never load code, HTML or SVG from an archive.
export function readArchive(data: unknown): Archive | null {
  if (!record(data)) return null
  const legacy = 'parameter_graph' in data
  const graph = legacy ? data.parameter_graph : record(data.result) ? data.result : data
  if (!legacy && (!record(graph) || !('nodes' in graph) ||
    (!('edges' in graph) && !(Array.isArray(graph.nodes) && graph.nodes.some(n => record(n) && 'neighbors' in n))))) return null
  check(record(graph) && Array.isArray(graph.nodes))
  check(graph.nodes.length && graph.nodes.length <= maxNodes, 'Choose a graph with 1 to 20,000 parameters.')
  const nodes: SummaryNode[] = []
  const adjacency = new Map<number, Set<number>>()
  const inequalities: Archive['inequalities'] = new Map()
  const labels: Archive['labels'] = new Map()
  const size = !legacy && record(graph.info) && 'size' in graph.info ? integer(graph.info.size) : undefined
  let arcs = 0
  for (const entry of graph.nodes) {
    check(record(entry))
    const id = integer(entry.id)
    check(!adjacency.has(id) && (size === undefined || id < size), 'Duplicate or out-of-range parameter ID.')
    const neighbors = new Set<number>()
    adjacency.set(id, neighbors)
    const node: SummaryNode = { id, neighbors: [] }
    nodes.push(node)
    if (entry.inequalities !== undefined) {
      const lines = entry.inequalities
      check(Array.isArray(lines) && lines.length <= 128 &&
        lines.every(line => typeof line === 'string' && line.length <= 16_384), 'Invalid parameter inequalities.')
      inequalities.set(id, lines)
    }
    if (legacy) continue
    if (typeof entry.essential === 'boolean') node.essential = entry.essential
    check(Array.isArray(entry.neighbors))
    arcs += entry.neighbors.length
    check(arcs <= 2 * maxEdges, 'Graphs can contain at most 150,000 edges.')
    for (const adjacent of entry.neighbors) {
      const target = integer(adjacent)
      check(id !== target && !neighbors.has(target), 'Invalid or repeated edge.')
      neighbors.add(target)
    }
    for (const key of ['sinks', 'sets', 'kind', 'region'] as const)
      if (entry[key] !== undefined) node[key] = integer(entry[key])
  }

  if (legacy) {
    check(Array.isArray(graph.links) && graph.links.length <= maxEdges, 'Expected a list of at most 150,000 edges.')
    for (const link of graph.links) {
      check(record(link))
      const a = integer(link.source), b = integer(link.target)
      const left = adjacency.get(a), right = adjacency.get(b)
      check(left && right && a !== b && !left.has(b), 'Invalid or repeated parameter edge.')
      left.add(b)
      right.add(a)
    }
    arcs = 2 * graph.links.length
    if (data.dynamics_database !== undefined) {
      check(Array.isArray(data.dynamics_database) && data.dynamics_database.length <= nodes.length)
      for (const row of data.dynamics_database) {
        check(record(row))
        const id = integer(row.parameter)
        check(adjacency.has(id) && !labels.has(id), 'Unknown or repeated dynamics parameter.')
        const entries = row.morse_graph === undefined ? [] : row.morse_graph
        check(Array.isArray(entries) && entries.length <= 4096)
        const seen = new Set<number>()
        labels.set(id, entries.map(entry => {
          check(record(entry) && typeof entry.label === 'string' && entry.label.length <= 4096, 'Invalid Morse label.')
          const node = integer(entry.node)
          check(!seen.has(node), 'Duplicate Morse node.')
          seen.add(node)
          return { node, label: entry.label }
        }))
      }
    }
  }
  for (const node of nodes) {
    for (const target of adjacency.get(node.id)!) {
      check(adjacency.get(target)?.has(node.id), 'A neighbor is missing or the adjacency list is asymmetric.')
      node.neighbors.push(target)
    }
  }
  const edges = arcs / 2
  if (!legacy && graph.edges !== undefined) check(graph.edges === edges, 'The saved edge count disagrees with the graph.')
  return { nodes, edges, inequalities, labels, source: legacy ? 'DSGRN database' : 'Studio run summary' }
}

type Props = { archive: Archive; name: string; onBack: () => void }

export default function ArchiveView({ archive, name, onBack }: Props) {
  const { nodes, edges, source } = archive
  const [id, select] = useState(nodes[0].id)
  const [mode, show] = useState<'all' | 'local'>('all')
  const [input, edit] = useState(String(id))
  const [invalid, warn] = useState(false)
  const index = nodes.findIndex(node => node.id === id)
  const row = nodes[index]
  const lines = archive.inequalities.get(id)
  const labels = archive.labels.get(id)
  function change(next: number) {
    select(next)
    edit(String(next))
    warn(false)
  }
  function step(delta: number) {
    change(nodes[(index + delta + nodes.length) % nodes.length].id)
  }
  return (
    <>
      <header className="top report-top">
        <div className="brand"><Network size={24} color="#08796e" /> DSGRN <span>Studio</span></div>
        <span className="report-label">{source} · Read-only</span>
        <button className="secondary small" onClick={onBack}><ChevronLeft size={14} /> Back to editor</button>
      </header>
      <main className="explore-page">
        <div className="results-head">
          <div>
            <h1>{name}</h1>
            <p>{number(nodes.length)} {nodes.length === 1 ? 'parameter' : 'parameters'} · {number(edges)} {edges === 1 ? 'edge' : 'edges'}</p>
          </div>
          <div className="segmented">
            <button aria-pressed={mode === 'all'} onClick={() => show('all')}>All parameters</button>
            <button aria-pressed={mode === 'local'} onClick={() => show('local')}>Neighborhood</button>
          </div>
        </div>
        <div className="archive-grid">
          <section className="card archive-graph" aria-label="Parameter graph">
            <ParameterGraph nodes={nodes} selected={id} onSelect={change} mode={mode} />
          </section>
          <section className="card archive-details">
            <form className="row" onSubmit={event => {
              event.preventDefault()
              if (/^\d+$/.test(input) && nodes.some(node => node.id === Number(input))) change(Number(input))
              else warn(true)
            }}>
              <div className="pager">
                <button type="button" aria-label="Previous parameter" disabled={nodes.length < 2} onClick={() => step(-1)}><ChevronLeft size={15} /></button>
                <input aria-label="Parameter ID" inputMode="numeric" maxLength={16} value={input} aria-invalid={invalid}
                  onChange={event => { edit(event.target.value); warn(false) }} onFocus={event => event.target.select()} />
                <button type="button" aria-label="Next parameter" disabled={nodes.length < 2} onClick={() => step(1)}><ChevronRight size={15} /></button>
              </div>
              <button className="secondary small">Go</button>
            </form>
            {invalid && <p role="alert" className="error">Enter an ID included in this file.</p>}
            <h2 aria-live="polite">Parameter {id}</h2>
            {row.sets != null && <div className="metric"><span>Morse sets</span><b>{number(row.sets)}</b></div>}
            {row.sinks != null && <div className="metric"><span>Minimal nodes</span><b>{number(row.sinks)}</b></div>}
            {row.kind != null && <div className="metric"><span>Conley–Morse graph type</span><b>{row.kind}</b></div>}
            {row.region != null && <div className="metric"><span>Region</span><b>{row.region}</b></div>}
            {!!lines?.length && <><h3>Inequalities</h3><pre>{lines.join('\n')}</pre></>}
            {!!labels?.length && <><h3>Morse labels</h3><pre>{labels.map(l => 'M' + l.node + '   ' + l.label).join('\n')}</pre></>}
            <h3>Neighbors in this file</h3>
            <pre>{row.neighbors.join(', ') || 'None'}</pre>
          </section>
        </div>
      </main>
    </>
  )
}
