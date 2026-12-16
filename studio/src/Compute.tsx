import { useState, useEffect } from 'react'
import {
  Activity,
  ArrowLeft,
  Box,
  Check,
  CircleAlert,
  Clock3,
  GitFork,
  Layers,
  Network,
  Play,
  Route,
  Workflow,
} from 'lucide-react'
import { number, duration } from './types'
import { api, hosted } from './api'
import type { Config, Info, Estimate, Product, Scope } from './types'
import { MiniNetwork } from './Canvas'
import Locate from './Locate'
import type { Design } from './network'

const outputs: [Product, string, string, React.ReactNode][] = [
  ['field', 'Rook fields', 'Cubical transitions and their flow grading.', <Activity />],
  ['morse', 'Conley–Morse graphs', 'Morse sets, Conley indices and reduced arrows.', <Workflow />],
  ['matrix', 'Connection matrices', 'Full PyCHomP boundary maps over GF(2).', <Box />],
  ['continuation', 'Shared-face restrictions', 'Grade the union across each selected edge.', <Route />],
  ['cohomology', 'Sheaf cohomology', 'Dimensions H⁰ and H¹ on the selected graph.', <Layers />],
]
const scopes: [Scope, string][] = [
  ['single', 'One parameter'],
  ['neighbors', 'Neighborhood'],
  ['factor', 'One factor'],
  ['subset', 'Custom IDs'],
  ['all', 'Full graph'],
]
export function defaults(d: Design, info?: Info): Config {
  const small = info && info.size <= 1600 && info.cells * info.size < 1000000
  return {
    name: d.name,
    spec: d.spec,
    scope: small ? 'all' : !info || info.cells > 100000 ? 'single' : 'neighbors',
    axis: 0,
    seed: 0,
    indices: [],
    level: 3,
    prune: true,
    products: ['field', 'morse'],
  }
}
// Keep unfinished edits in the input controls only. Hidden selections must
// never send NaN or stale indices with an unrelated scope.
export function requestConfig(c: Config): Config {
  return {
    ...c,
    seed: c.scope === 'subset' || c.scope === 'all' ? 0 : c.seed,
    indices: c.scope === 'subset' ? c.indices : [],
    axis: c.scope === 'factor' ? c.axis : 0,
  }
}
function changeProducts(products: Product[], p: Product): Product[] {
  const selected = new Set(products)
  const chain: Product[] = ['field', 'morse', 'continuation', 'cohomology']
  if (p === 'matrix') {
    if (selected.has(p)) selected.delete(p)
    else selected.add(p)
  } else if (selected.has(p)) chain.slice(chain.indexOf(p)).forEach((v) => selected.delete(v))
  else chain.slice(0, chain.indexOf(p) + 1).forEach((v) => selected.add(v))
  return [...selected]
}
type Props = {
  info: Info
  config: Config
  onChange: (c: Config) => void
  onRun: () => void
  onBack: () => void
  starting: boolean
}
export default function Compute({ info, config: c, onChange, onRun, onBack, starting }: Props) {
  const [ids, setIds] = useState(c.indices.join(', ')),
    [seed, setSeed] = useState(String(c.seed))
  const [estimate, setEstimate] = useState<Estimate | null>(null),
    [error, setError] = useState('')
  const apply = (values: Partial<Config>) => {
    setEstimate(null)
    setError('')
    const next = { ...c, ...values }
    if (next.scope === 'subset' || next.scope === 'all' || (next.seed !== c.seed && !values.point)) delete next.point
    onChange(next)
  }
  const badIds =
    c.scope === 'subset' &&
    (!/^\s*\d+(?:[\s,]+\d+)*\s*$/.test(ids) || c.indices.some((i) => !Number.isSafeInteger(i)))
  const badSeed =
    !['all', 'subset'].includes(c.scope) && (!/^\d+$/.test(seed) || !Number.isSafeInteger(c.seed))
  useEffect(() => {
    let active = true
    if (badIds || badSeed) {
      setError('Use whole-number parameter IDs.')
      return
    }
    const timer = setTimeout(
      () =>
        api<Estimate>('estimate', requestConfig(c))
          .then((e) => {
            if (active) setEstimate(e)
          })
          .catch((e) => {
            if (active) setError(e.message)
          }),
      hosted ? 350 : 120,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [c, badIds, badSeed])
  return (
    <div className="compute-page">
      <div className="compute-header">
        <div>
          <button className="text-btn" onClick={onBack}>
            <ArrowLeft size={15} />
            Edit network
          </button>
          <h1>Configure computation</h1>
        </div>
        <div className="row compute-badge">
          <MiniNetwork spec={c.spec} />
          <div>
            <b>{c.name}</b>
            <small>
              {info.dimension} nodes · {number(info.size)} parameters
            </small>
          </div>
        </div>
      </div>
      <div className="compute-grid">
        <div>
          <section className="card setup">
            <div className="lookup-title">
              <h2>Parameter selection</h2>
              {!info.factors.some(f => f.boolean) && (
                <Locate spec={c.spec} initial={c.point} onCompute={(id, values) => {
                  setSeed(String(id))
                  apply({ scope: 'single', seed: id, point: values })
                }} />
              )}
            </div>
            <div className="scope">
              {scopes.map(([scope, name]) => (
                <button key={scope} aria-pressed={scope === c.scope} onClick={() => apply({ scope })}>
                  {name}
                </button>
              ))}
            </div>
            {c.scope === 'all' ? (
              <p>Compute all {number(info.size)} parameters in this network.</p>
            ) : c.scope === 'subset' ? (
              <label className="group">
                Parameter IDs
                <input
                  value={ids}
                  onChange={(e) => {
                    setIds(e.target.value)
                    apply({
                      indices: e.target.value
                        .trim()
                        .split(/[\s,]+/)
                        .filter(Boolean)
                        .map(Number),
                    })
                  }}
                  placeholder="e.g. 27, 47, 127"
                />
              </label>
            ) : (
              <div className="row">
                <label className="group">
                  {c.scope === 'single' ? 'Parameter ID' : 'Seed ID'}
                  <input
                    inputMode="numeric"
                    value={seed}
                    onChange={(e) => {
                      setSeed(e.target.value)
                      apply({ seed: Number(e.target.value) })
                    }}
                  />
                </label>
                {c.scope === 'factor' ? (
                  <label className="group">
                    Vary the logic and threshold order of
                    <select value={c.axis} onChange={(e) => apply({ axis: +e.target.value })}>
                      {info.names.map((v, i) => (
                        <option key={v} value={i}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>
                    {c.scope === 'neighbors'
                      ? 'Include every codimension-one neighbor.'
                      : 'Valid IDs range from 0 to ' + number(info.size - 1) + '.'}
                  </p>
                )}
              </div>
            )}
            {c.point && (
              <div className="lookup-match">
                <div className="row spread">
                  <b>Sample located at #{c.seed}</b>
                  <button className="text-btn" onClick={() => apply({ point: undefined })}>Detach sample</button>
                </div>
                <small>The run saves this vector with the seed. DSGRN computes the dynamics of its parameter node.</small>
              </div>
            )}
            {c.scope === 'subset' && (
              <p>
                Separate IDs with spaces or commas. Only edges between the selected parameters are
                included.
              </p>
            )}
          </section>
          <section className="card setup">
            <h2>What to compute</h2>
            <div className="output fixed">
              <Network />
              <div>
                <b>Parameter graph</b>
                <p>Parameter regions, inequalities and adjacency.</p>
              </div>
              <span>Included</span>
            </div>
            {outputs.map(([key, name, desc, icon]) => (
              <button
                key={key}
                className="output"
                role="checkbox"
                aria-checked={c.products.includes(key)}
                onClick={() => apply({ products: changeProducts(c.products, key) })}
              >
                {icon}
                <div>
                  <b>{name}</b>
                  <p>{desc}</p>
                </div>
                <i>{c.products.includes(key) && <Check size={15} />}</i>
              </button>
            ))}
          </section>
        </div>
        <aside>
          <section className="card setup">
            <h2>Dynamics</h2>
            <label className="group">
              Rook-field level
              <select
                value={c.level}
                onChange={(e) => apply({ level: +e.target.value })}
                disabled={!c.products.length}
              >
                {[0, 1, 2, 3].map((i) => (
                  <option key={i} value={i}>
                    F{i} · {i === 0 ? 'Rule 0' : 'Rules 0–' + i}
                  </option>
                ))}
              </select>
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={c.prune}
                disabled={!c.products.includes('morse')}
                onChange={(e) => apply({ prune: e.target.checked })}
              />
              Gradient pruning
            </label>
            <p>
              Applies to endpoint Morse sets. Shared faces use the union of the endpoint maps and their
              own grading.
            </p>
          </section>
          <section className="card setup run-summary">
            <h2>Run estimate</h2>
            {error ? (
              <div className="alert">
                <CircleAlert />
                {error}
                {hosted && !badIds && !badSeed && (
                  <button className="text-btn" onClick={() => apply({})}>Retry estimate</button>
                )}
              </div>
            ) : estimate ? (
              <>
                <div className="summary-count">
                  <GitFork />
                  {number(estimate.count)} parameter{estimate.count !== 1 ? 's' : ''}
                </div>
                <div className="metric">
                  <span>Selected edges</span>
                  <b>{number(estimate.edges)}</b>
                </div>
                <div className="metric">
                  <span>
                    <Clock3 size={14} />
                    Compute time
                  </span>
                  <b>{estimate.seconds < 1 ? '< 1 s' : '~ ' + duration(estimate.seconds)}</b>
                </div>
                <div className="metric">
                  <span>Peak memory</span>
                  <b>~ {number(estimate.memoryMB)} MB</b>
                </div>
                <p>
                  Approximate single-worker cost based on grid size. Setup and disk time vary. An
                  identical saved run opens immediately.
                </p>
                {!estimate.edges && c.products.includes('continuation') && (
                  <div className="alert">
                    No shared edges in this selection. Add adjacent parameters to see restrictions.
                  </div>
                )}
              </>
            ) : (
              <p>Checking selection…</p>
            )}
            {hosted && (
              <p>Reopen runs in this browser for up to 7 days. Export results to keep them.</p>
            )}
            <button className="primary" disabled={starting || !estimate || !!error} onClick={onRun}>
              <Play size={16} fill="currentColor" />
              {starting ? 'Starting…' : 'Run computation'}
            </button>
          </section>
        </aside>
      </div>
    </div>
  )
}
