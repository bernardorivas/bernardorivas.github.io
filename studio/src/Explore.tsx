import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Expand,
  Minimize2,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react'
import { number, duration } from './types'
import { api } from './api'
import type { Config, Detail, Field, Job, Morse, Result, Matrix, Face } from './types'
import ParameterGraph from './ParameterGraph'
import PhaseView, { morseColor } from './PhaseView'
import { cellCount, morseDiagram } from './morseDiagram'
import Locate from './Locate'
import SamplePanel from './SamplePanel'
import type { Point, SummaryNode } from './types'

function count(n: number, unit: string) {
  return number(n) + ' ' + unit + (n === 1 ? '' : 's')
}
type Props = {
  job: Job
  result: Result
  cellCounts: [boolean, (show: boolean) => void]
  onDetail: (d?: Detail) => void
  onConfigure?: (config: Config) => void
  offline?: Record<number, Detail>
  initial?: number
}
function NativeMorse({
  graph,
  showCounts,
  chosen,
  pick,
}: {
  graph: Morse
  showCounts: boolean
  chosen: number[] | null
  pick: (k: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const container = ref.current!
    if (graph.renderError) {
      container.textContent = graph.renderError
      return
    }
    const svg = morseDiagram(graph, showCounts, true)
    container.replaceChildren(svg ?? 'Unable to display this diagram.')
  }, [graph, showCounts])
  useEffect(() => {
    ref.current?.querySelectorAll('.node').forEach((g) => {
      const selected = chosen?.includes(Number(g.getAttribute('data-id')))
      g.classList.toggle('selected', !!selected)
      g.classList.toggle('dimmed', !!chosen && !selected)
      g.setAttribute('aria-pressed', selected ? 'true' : 'false')
    })
  }, [chosen, graph, showCounts])
  function choose(e: React.SyntheticEvent) {
    const g = (e.target as Element).closest('.node')
    if (g) pick(Number(g.getAttribute('data-id')))
  }
  return (
    <div
      ref={ref}
      className={'native-morse' + (graph.vertices.length === 1 ? ' singleton' : '')}
      onClick={choose}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          choose(e)
        }
      }}
    />
  )
}

function Panel({
  title,
  actions,
  children,
  style,
}: {
  title: string
  actions?: React.ReactNode
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  const [big, expand] = useState(false)
  useEffect(() => {
    if (!big) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [big])
  return (
    <section className="card panel-slot" style={style}>
      <div className={'panel' + (big ? ' big' : '')}>
        <div className="panel-top">
          <h2>{title}</h2>
          <div className="row">
            {actions}
            <button
              className="icon"
              title={big ? 'Restore' : 'Expand ' + title}
              onClick={() => expand(!big)}
            >
              {big ? <Minimize2 size={16} /> : <Expand size={16} />}
            </button>
          </div>
        </div>
        {children}
      </div>
    </section>
  )
}
function ParameterRegion({
  detail,
  format,
  show,
}: {
  detail: Detail
  format: string
  show: (f: string) => void
}) {
  return (
    <Panel
      title="Parameter region"
      actions={
        <select
          aria-label="Parameter notation"
          className="compact"
          value={format}
          onChange={(e) => show(e.target.value)}
        >
          {['Partial orders', 'Named thresholds', 'Inequalities', 'Parameter code', ...(detail.Parameter ? ['Sample values'] : [])].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      }
    >
      <div className="order-table">
        {format === 'Sample values' && detail.Parameter ? (
          Object.entries(detail.Parameter).map(([name, value]) =>
            <div key={name}><code>{name}</code><span>{value}</span></div>)
        ) : format === 'Parameter code' ? (
          <pre>{detail.code}</pre>
        ) : format === 'Inequalities' ? (
          <pre>{detail.inequalities.join('\n')}</pre>
        ) : (
          (format === 'Partial orders' ? detail.orders : detail.named).split('\n').map((line, k) => (
            <div key={k}>
              <code>
                {line.split(/(t\d+|T\[[^\]]+\])/g).map((s, i) => (i % 2 ? <b key={i}>{s}</b> : s))}
              </code>
              <span>{detail.hex[k]}</span>
            </div>
          ))
        )}
      </div>
    </Panel>
  )
}
function Differential({ matrix }: { matrix: Matrix }) {
  const [dense, set] = useState(matrix.generators.length <= 24)
  const ids = matrix.generators
  return (
    <Panel
      title="Connection matrix"
      actions={
        <button className="text-btn" disabled={ids.length > 90} onClick={() => set(!dense)}>
          {ids.length > 90 ? 'Sparse' : dense ? 'Show columns' : 'Show matrix'}
        </button>
      }
    >
      <div className="matrix-body">
        <p>
          GF(2) · {number(ids.length)} generators · {number(matrix.edges.length)} nonzero entries
        </p>
        {ids.length === 0 ? (
          <p>There are no generators in the reduced complex.</p>
        ) : dense && ids.length <= 90 ? (
          <table className="grid-table">
            <thead>
              <tr>
                <th>Δ</th>
                {ids.map((v) => (
                  <th key={v.id} title={`Degree ${v.degree} · Grade ${v.grade}`}>
                    {v.id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ids.map((i) => (
                <tr key={i.id}>
                  <th>{i.id}</th>
                  {ids.map((j) => (
                    <td key={j.id} className={j.boundary.includes(i.id) ? 'unit' : ''}>
                      {+j.boundary.includes(i.id)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="grid-table">
            <thead>
              <tr>
                <th>Generator</th>
                <th>Degree</th>
                <th>Grade</th>
                <th>Boundary</th>
              </tr>
            </thead>
            <tbody>
              {ids.map((v) => (
                <tr key={v.id}>
                  <td>{v.id}</td>
                  <td>{v.degree}</td>
                  <td>{v.grade}</td>
                  <td>{v.boundary.map((x) => 'e' + x).join(' + ') || '0'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Panel>
  )
}
function FaceComparison({
  current,
  other,
  face,
  showCounts,
  flip,
}: {
  current: Detail
  other: Detail
  face: Face
  showCounts: boolean
  flip: () => void
}) {
  const [k, pick] = useState(
    Math.max(
      0,
      face.columns.findIndex((c) => c.left.length !== c.right.length),
    ),
  )
  const [table, toggle] = useState(false)
  const keys = current.id === face.a ? (['left', 'right'] as const) : (['right', 'left'] as const)
  const active = face.columns[k]
  const changedLogic = current.hex.some((hex, i) => hex !== other.hex[i])
  // A logic flip changes one production inequality. An order swap can
  // also relabel many bounds, so display just the threshold chain there.
  const delta = (a: Detail, b: Detail) =>
    a.inequalities.find((t) => !b.inequalities.includes(t) && (changedLogic || t.startsWith('0 < T[')))
  const setNames = (ids: number[]) => ids.map((x) => 'M' + x).join(' + ') || '0'
  return (
    <>
      <div className="crossing">
        <b>{changedLogic ? 'Inequality change' : 'Threshold swap'}</b>
        <code>{delta(current, other)}</code>
        <ArrowRight size={15} />
        <code>{delta(other, current)}</code>
      </div>
      <div className={current.hex.length > 2 ? 'pair many' : 'pair'}>
        {[current, other].map((d, side) => (
          <Panel
            key={d.id}
            title={'Parameter #' + d.id}
            actions={
              !side ? (
                <button className="text-btn" onClick={flip}>
                  <ArrowLeftRight size={15} />
                  Swap
                </button>
              ) : null
            }
          >
            <NativeMorse
              graph={d.morse!}
              showCounts={showCounts}
              chosen={active?.[keys[side]] ?? null}
              pick={(v) => {
                const j = face.columns.findIndex((c) => c[keys[side]].includes(v))
                if (j >= 0) pick(j)
              }}
            />
            <div className="order-table pair-orders">
              {d.orders.split('\n').map((s, i) => (
                <div key={i}>
                  <code className={s !== [other, current][side].orders.split('\n')[i] ? 'changed' : ''}>
                    {s}
                  </code>
                  <span>{d.hex[i]}</span>
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>
      <section className="card setup">
        <div className="row spread">
          <h2>Shared-face restrictions</h2>
          <button className="secondary small" onClick={() => toggle(!table)}>
            {table ? 'Show sets' : 'GF(2) matrices'}
          </button>
        </div>
        <p>
          The shared map uses the union of both transition sets. Choose a column to see which endpoint
          sets lie in that union grade.
        </p>
        {active ? (
          <>
            {table ? (
              <div className="pair tables">
                {[current, other].map((d, side) => (
                  <table key={side} className="grid-table">
                    <thead>
                      <tr>
                        <th>#{d.id}</th>
                        {face.columns.map((c, i) => (
                          <th key={c.grade}>
                            <button className="text-btn" aria-pressed={i === k} onClick={() => pick(i)}>
                              F{i}
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {d.morse!.vertices.map((v) => (
                        <tr key={v.id}>
                          <th>M{v.id}</th>
                          {face.columns.map((c) => (
                            <td key={c.grade} className={c[keys[side]].includes(v.id) ? 'unit' : ''}>
                              {+c[keys[side]].includes(v.id)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
              </div>
            ) : (
              <div className="chips">
                {face.columns.map((c, i) => (
                  <button key={c.grade} aria-pressed={i === k} onClick={() => pick(i)}>
                    {setNames(c[keys[0]])} ← F{i} → {setNames(c[keys[1]])}
                  </button>
                ))}
              </div>
            )}
            <p>
              F{k} · Union grade {active.grade} · {number(active.cells)} top{' '}
              {active.cells === 1 ? 'cell' : 'cells'}
            </p>
          </>
        ) : (
          <p>No surviving shared sets.</p>
        )}
      </section>
    </>
  )
}

export default function Explore({ job, result: r, cellCounts, onDetail, onConfigure, offline, initial }: Props) {
  const cfg = job.config,
    base = 'runs/' + job.id + '/parameters/'
  const load = useMemo(
    () => (i: number) => (offline ? Promise.resolve(offline[i]) : api<Detail>(base + i)),
    [base, offline],
  )
  const [id, setId] = useState(
    () => r.nodes.find((n) => n.id === (initial ?? cfg.seed))?.id ?? r.nodes[0].id,
  )
  const [input, setInput] = useState(String(id)),
    [err, fail] = useState('')
  const [view, setView] = useState<'Workspace' | 'Compare' | 'Matrix' | 'Sample'>('Workspace')
  const [sampler, mountSampler] = useState(false)
  const [coverage, setCoverage] = useState<SummaryNode[]>()
  const continuous = !r.info.factors.some(f => f.boolean)
  const [format, showFormat] = useState(cfg.point && id === cfg.seed ? 'Sample values' : 'Partial orders')
  const [panels, setPanels] = useState([
    ...(r.nodes.length > 1 ? ['Parameter graph'] : []),
    'Conley–Morse graph',
    'Cubical complex',
    'Parameter region',
  ])
  const [detail, setDetail] = useState<Detail>(),
    [other, setOther] = useState<Detail>(),
    [target, setTarget] = useState<number>()
  const [sel, choose] = useState<number | null>(null),
    [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'local' | 'all' | 'regions'>(r.nodes.length <= 80 ? 'all' : 'local')
  const [layout, setLayout] = useState(47)
  const [filter, filterBy] = useState('all')
  const [showBoundary, setShowBoundary] = useState(false)
  const [showCounts, setShowCounts] = cellCounts
  const countControl = (
    <label className="cell-count-control" title="Count top-dimensional cells in each Morse set">
      <input type="checkbox" aria-label="Show cell counts" checked={showCounts}
        onChange={(event) => setShowCounts(event.target.checked)} />
      Show cell counts
    </label>
  )
  const [menu, showMenu] = useState(false)
  const row = r.nodes.find((n) => n.id === id)!
  const cont = r.continuation,
    coh = cont?.cohomology
  const graph = cfg.products.includes('morse'),
    field = cfg.products.includes('field')
  const available = [
    'Parameter graph',
    ...(graph ? ['Conley–Morse graph'] : []),
    ...(field ? ['Cubical complex'] : []),
    'Parameter region',
  ]
  const has = (s: string) => panels.includes(s) && available.includes(s)
  const matches = useMemo(
    () => r.nodes.filter((v) => filter === 'all' || filter === 's' + v.sinks || filter === 't' + v.kind),
    [r, filter],
  )
  const selected = detail?.morse?.vertices.find((v) => v.id === sel)
  const face = useMemo(
    () => cont?.edges.find((e) => (e.a === id && e.b === target) || (e.a === target && e.b === id)),
    [cont, id, target],
  )
  const revision = useRef(0)
  function change(i: number, keep?: number) {
    if (format === 'Sample values' && i !== cfg.seed) showFormat('Partial orders')
    setId(i)
    setInput(String(i))
    fail('')
    choose(null)
    filterBy('all')
    const node = r.nodes.find((n) => n.id === i)!
    setTarget(keep ?? node.neighbors[0])
  }
  function openResult(i: number) {
    change(i)
    setView('Workspace')
  }
  function computeAt(i: number, values: Point) {
    onConfigure?.({ ...cfg, scope: 'single', seed: i, point: values, indices: [], axis: 0 })
  }
  function highlight(compatible: number[], excluded: number[], unresolved: number[]) {
    const state = new Map<number, SummaryNode['coverage']>()
    compatible.forEach(i => state.set(i, 'Compatible'))
    excluded.forEach(i => state.set(i, 'Excluded'))
    unresolved.forEach(i => state.set(i, 'Unresolved'))
    setCoverage(r.nodes.map(n => ({ ...n, coverage: state.get(n.id) ?? 'Untested' })))
    if (!has('Parameter graph')) setPanels([...panels, 'Parameter graph'])
    setMode('all')
    setView('Workspace')
  }
  useEffect(() => {
    let live = true
    revision.current++
    setBusy(false)
    setDetail(undefined)
    onDetail(undefined)
    load(id)
      .then((d) => {
        if (live) {
          setDetail(d)
          onDetail(d)
        }
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [id, load, onDetail])
  useEffect(() => {
    setTarget((v) => (v !== undefined && row.neighbors.includes(v) ? v : row.neighbors[0]))
  }, [row])
  useEffect(() => {
    setOther(undefined)
    if (target === undefined || view !== 'Compare') return
    let live = true
    load(target)
      .then((d) => {
        if (live) setOther(d)
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [target, view, load])
  async function slice(axes: number[], fixed: number[]) {
    const token = ++revision.current
    setBusy(true)
    fail('')
    try {
      const f = await api<Field>(base + id + '/slice', { axes, fixed })
      if (revision.current === token && detail) {
        const d = { ...detail, field: f }
        setDetail(d)
        onDetail(d)
        return true
      }
    } catch (e) {
      if (revision.current === token) fail((e as Error).message)
    } finally {
      if (revision.current === token) setBusy(false)
    }
    return false
  }
  function step(next: number) {
    const index = matches.findIndex((v) => v.id === id)
    const dest = matches[index < 0 ? 0 : (index + next + matches.length) % matches.length]
    if (dest) change(dest.id)
    filterBy(filter)
  }
  const showLeft = has('Parameter graph') || has('Parameter region'),
    showRight = has('Conley–Morse graph') || has('Cubical complex')
  const toggle = (n: number | null) => choose((v) => (v === n ? null : n))
  const space = useRef<HTMLDivElement>(null)
  function moveSplit(e: React.PointerEvent) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      const rect = space.current!.getBoundingClientRect()
      setLayout(Math.min(70, Math.max(30, ((e.clientX - rect.x) / rect.width) * 100)))
    }
  }
  return (
    <div className="explore-page">
      <div className="results-head">
        <div>
          <h1>{cfg.name}</h1>
          <p>
            {number(r.nodes.length)} of {number(r.info.size)} parameters · {count(r.edges, 'edge')}
            {graph ? ' · ' + count(r.types, 'type') + ' · ' + count(r.regions, 'region') : ''}
            {cfg.products.length ? ' · F' + cfg.level : ''}{job.elapsed > 0 && ' · ' + duration(job.elapsed)}
          </p>
        </div>
        <div className="row">
          <div className="segmented">
            {(['Workspace', 'Compare', 'Matrix', 'Sample'] as const)
              .filter(
                (v) =>
                  v === 'Workspace' ||
                  (v === 'Sample' && continuous && !!onConfigure && !offline) ||
                  (v === 'Compare' && cont) ||
                  (v === 'Matrix' && cfg.products.includes('matrix')),
              )
              .map((v) => (
                <button aria-pressed={v === view} key={v} onClick={() => {
                  if (v === 'Sample') mountSampler(true)
                  setView(v)
                }}>
                  {v}
                </button>
              ))}
          </div>
          {view === 'Workspace' && (
            <div className="dropdown">
              <button className="secondary small" onClick={() => showMenu(!menu)}>
                <SlidersHorizontal size={15} />
                Panels
              </button>
              {menu && (
                <>
                  <div className="dismiss" onClick={() => showMenu(false)} />
                  <div className="popover">
                    {available.map((p) => (
                      <label key={p}>
                        <input
                          type="checkbox"
                          checked={has(p)}
                          disabled={has(p) && available.filter(has).length === 1}
                          onChange={() =>
                            setPanels(has(p) ? panels.filter((t) => t !== p) : [...panels, p])
                          }
                        />
                        {p}
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {onConfigure && (
            <button className="secondary small" onClick={() => onConfigure(cfg)}>
              <Settings2 size={16} />
              Settings
            </button>
          )}
        </div>
      </div>
      <div className="row nav-row">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (!/^\d+$/.test(input) || !r.nodes.some((v) => v.id === +input))
              fail('Enter a parameter ID included in this run.')
            else change(+input)
          }}
        >
          <label htmlFor="parameter">Parameter</label>
          <div className="pager">
            <button
              type="button"
              disabled={matches.length < 2}
              title="Previous result"
              onClick={() => step(-1)}
            >
              <ChevronLeft size={15} />
            </button>
            <input
              id="parameter"
              aria-label="Parameter ID"
              inputMode="numeric"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              disabled={matches.length < 2}
              title="Next result"
              onClick={() => step(1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </form>
        {continuous && (view === 'Workspace' || view === 'Sample') && (
          <Locate spec={cfg.spec} result={r} offline={offline} initial={detail?.Parameter}
            onOpen={openResult} onCompute={onConfigure ? computeAt : undefined} />
        )}
        {graph && view === 'Workspace' && (
          <select
            className="compact"
            aria-label="Filter results"
            value={filter}
            onChange={(e) => {
              const f = e.target.value,
                match = r.nodes.find((n) => f === 's' + n.sinks || f === 't' + n.kind)
              if (match) change(match.id)
              filterBy(f)
            }}
          >
            <option value="all">All parameters</option>
            {[...new Set(r.nodes.map((v) => v.sinks!))]
              .sort((a, b) => a - b)
              .map((s) => (
                <option key={'s' + s} value={'s' + s}>
                  {s} {s === 1 ? 'minimal node' : 'minimal nodes'}
                </option>
              ))}
            {Array.from({ length: r.types }, (_, k) => (
              <option value={'t' + k} key={k}>
                Conley–Morse graph type {k}
              </option>
            ))}
          </select>
        )}
        {view === 'Workspace' && filter !== 'all' && <span>{matches.length} matches</span>}
        {view === 'Compare' && row.neighbors.length > 0 && (
          <>
            <ArrowRight size={16} />
            <select
              className="compact"
              aria-label="Compare neighbor"
              value={target ?? ''}
              onChange={(e) => setTarget(+e.target.value)}
            >
              {row.neighbors.map((i) => (
                <option value={i} key={i}>
                  Neighbor #{i}
                </option>
              ))}
            </select>
            {countControl}
          </>
        )}
        {graph && (
          <span className="result-meta">
            {row.essential !== undefined && (row.essential ? 'Essential · ' : 'Nonessential · ')}
            <span title="Conley–Morse graph type">Type {row.kind}</span> · Region {row.region} · {count(row.sets!, 'set')} ·{' '}
            {count(row.sinks!, 'minimal node')}
          </span>
        )}
      </div>
      {err && <p className="alert">{err}</p>}
      {sampler && (
        <div hidden={view !== 'Sample'}>
          <SamplePanel result={r} id={id} onSelect={openResult} onCompute={computeAt} onCoverage={highlight} />
        </div>
      )}
      {view === 'Workspace' && (
        <div
          className={'results' + (!showLeft || !showRight ? ' single' : '')}
          ref={space}
          style={
            showLeft && showRight
              ? { gridTemplateColumns: `minmax(0,${layout}fr) 14px minmax(0,${100 - layout}fr)` }
              : undefined
          }
        >
          {showLeft && (
            <div className="result-side">
              {has('Parameter graph') && (
                <Panel
                  title="Parameter graph"
                  actions={
                    <>
                    {coverage && <button className="text-btn" onClick={() => setCoverage(undefined)}>Clear coverage</button>}
                    <select
                      className="compact"
                      aria-label="Graph scope"
                      value={mode}
                      onChange={(e) => setMode(e.target.value as typeof mode)}
                    >
                      <option value="local">Neighborhood</option>
                      <option value="all">All computed</option>
                      {graph && <option value="regions">Collapse regions</option>}
                    </select>
                    </>
                  }
                >
                  <div className="plot-area">
                    <ParameterGraph
                      nodes={coverage ?? r.nodes}
                      selected={id}
                      onSelect={(i) => change(i)}
                      mode={mode}
                    />
                  </div>
                </Panel>
              )}
              {has('Parameter region') && detail && (
                <div
                  className={
                    'region-slot' +
                    (detail.hex.length > 2 ? ' many' : '') +
                    (!has('Parameter graph') ? ' fill' : '')
                  }
                >
                  <ParameterRegion detail={detail} format={format} show={showFormat} />
                </div>
              )}
            </div>
          )}
          {showLeft && showRight && (
            <div
              className="split"
              title="Drag to resize"
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={moveSplit}
            />
          )}
          {showRight && (
            <div className="result-side">
              {has('Conley–Morse graph') && (
                <Panel
                  title="Conley–Morse graph"
                  actions={
                    sel !== null ? (
                      <button className="text-btn" onClick={() => choose(null)}>
                        Clear selection
                      </button>
                    ) : null
                  }
                >
                  {detail?.morse && (
                    <NativeMorse
                      graph={detail.morse}
                      showCounts={showCounts}
                      chosen={sel === null ? null : [sel]}
                      pick={toggle}
                    />
                  )}
                  <div className="graph-caption">
                    {selected ? (
                      <>
                        <i style={{ background: morseColor(selected.id) }} />M{selected.id} · Grade{' '}
                        {selected.grade} · ({selected.ranks.join(', ')})
                        {showCounts && ' ' + cellCount(selected.size)}
                      </>
                    ) : (
                      <>Morse set · Conley index</>
                    )}
                    {countControl}
                  </div>
                </Panel>
              )}
              {has('Cubical complex') && (
                <Panel
                  title="Cubical complex"
                  actions={<span className="subtle">{r.info.dimension}D · Rook field F{cfg.level}</span>}
                >
                  {detail?.field && (
                    <div className="plot-area">
                      <PhaseView
                        key={id}
                        field={detail.field}
                        morse={detail.morse}
                        showBoundary={showBoundary}
                        setShowBoundary={setShowBoundary}
                        names={r.info.names}
                        selected={sel}
                        onSelect={choose}
                        onSlice={offline ? undefined : slice}
                        busy={busy}
                      />
                    </div>
                  )}
                </Panel>
              )}
            </div>
          )}
        </div>
      )}
      {view === 'Compare' &&
        (face && detail && other && other.id === target ? (
          <FaceComparison
            key={face.a + '-' + face.b}
            face={face}
            showCounts={showCounts}
            current={detail}
            other={other}
            flip={() => change(other.id, id)}
          />
        ) : (
          <p className="center">
            {row.neighbors.length
              ? 'Loading shared face…'
              : 'This parameter has no selected neighbors. Run a neighborhood to compute its shared faces.'}
          </p>
        ))}
      {view === 'Matrix' && detail?.matrix && (
        <div className="matrix-panel">
          <Differential matrix={detail.matrix} />
        </div>
      )}
      {coh && view !== 'Sample' && (
        <div className="cohomology">
          <b>Sheaf cohomology · GF(2)</b>
          <strong>dim H⁰ = {number(coh.h0)}</strong>
          <strong>dim H¹ = {number(coh.h1)}</strong>
          <span>
            C⁰ → C¹ · {number(coh.c0)} → {number(coh.c1)} · Rank {number(coh.rank)} · {coh.boundary}{' '}
            one-sided faces
          </span>
        </div>
      )}
      {view === 'Workspace' && detail && (
        <div className="neighbor-bar">
          <b>
            {onConfigure && detail.neighbors.some((n) => !row.neighbors.includes(n))
              ? 'Neighbors · ↗ configures a pair'
              : 'Neighbors'}
          </b>
          {detail.neighbors.map((i) =>
            row.neighbors.includes(i) ? (
              <button key={i} onClick={() => change(i)}>
                {i}
              </button>
            ) : onConfigure ? (
              <button
                key={i}
                className="outside"
                title="Configure this neighbor"
                onClick={() => onConfigure({ ...cfg, scope: 'subset', indices: [id, i] })}
              >
                {i} ↗
              </button>
            ) : (
              <span key={i} title="Outside saved selection">
                {i}
              </span>
            ),
          )}
          {!detail.neighbors.length && <span>None</span>}
        </div>
      )}
    </div>
  )
}
