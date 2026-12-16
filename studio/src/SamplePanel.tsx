import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, GitFork, Plus, X } from 'lucide-react'
import { api, hosted } from './api'
import { number, save, type Result } from './types'
import './SamplePanel.css'

type Values = Record<string, number>
type Props = {
  result: Result
  id: number
  onSelect: (id: number) => void
  onCompute: (id: number, values: Values) => void
  onCoverage: (compatible: number[], excluded: number[], unresolved: number[]) => void
}
type Schema = { names: string[]; method: 'log' | 'direct' }
type Mode = 'representative' | 'random' | 'screen' | 'pair' | 'ranges' | 'volume'
type Scope = 'single' | 'region' | 'type' | 'all' | 'custom'
type Rule = { left: string; op: '=' | '<=' | '>=' | '<' | '>'; factor: string; right: string }
type Request = {
  spec: string
  ids: number[]
  mode: Mode
  count: number
  seed: number
  lower: number
  upper: number
  margin: number
  constraints: { left: string; op: Rule['op']; factor: number; right: string | null }[]
}
type Draw = {
  ranges?: Record<string, [number, number]>
  compatible: number[]
  excluded: number[]
  unresolved: number[]
  samples: { id: number; values: Values }[]
  method: Schema['method']
}

const modes = {
  representative: 'Representative',
  random: 'Random by ID',
  volume: 'Random by log volume',
  screen: 'Screen only',
  ranges: 'Parameter ranges',
  pair: 'Neighbor pair',
}
const bounds = { type: 'number', required: true, min: 1e-12, max: 1e12, step: 'any' }

function Constraints({ names, rules, set }: { names: string[]; rules: Rule[]; set: (rules: Rule[]) => void }) {
  const options = names.map(name => <option key={name}>{name}</option>)
  return (
    <div className="sample-rules">
      <div className="row spread">
        <h3>Constraints</h3>
        <button type="button" className="text-btn" disabled={rules.length >= 64 || !names.length}
          onClick={() => set([...rules, { left: names[0], op: '=', factor: '1', right: '' }])}>
          <Plus size={15} /> Add constraint
        </button>
      </div>
      {!rules.length && <small>Fix a value or compare two values using a multiplier.</small>}
      {rules.map((r, i) => {
        const update = (changes: Partial<Rule>) => set(rules.map((x, j) => j === i ? { ...x, ...changes } : x))
        return (
          <div className="sample-rule" key={i}>
            <select className="compact" aria-label={'Left variable ' + (i + 1)}
              value={r.left} onChange={e => update({ left: e.target.value })}>{options}</select>
            <select className="compact" aria-label={'Comparison ' + (i + 1)}
              value={r.op} onChange={e => update({ op: e.target.value as Rule['op'] })}>
              <option>=</option><option value="<=">≤</option><option value=">=">≥</option>
              <option value="<">&lt;</option><option value=">">&gt;</option>
            </select>
            <input {...bounds} className="compact" aria-label={'Multiplier ' + (i + 1)}
              value={r.factor} onChange={e => update({ factor: e.target.value })} />
            <span>×</span>
            <select className="compact" aria-label={'Right variable ' + (i + 1)}
              value={r.right} onChange={e => update({ right: e.target.value })}>
              <option value="">1 (constant)</option>{options}
            </select>
            <button type="button" className="icon" aria-label={'Remove constraint ' + (i + 1)}
              onClick={() => set(rules.filter((_, j) => j !== i))}><X size={16} /></button>
          </div>
        )
      })}
    </div>
  )
}

function Batch({ request, draw, names, onCoverage, onCompute, onSelect }:
  { request: Request; draw: Draw; names: string[] } & Pick<Props, 'onSelect' | 'onCompute' | 'onCoverage'>) {
  const [index, select] = useState(0)
  const { samples, compatible, excluded, unresolved } = draw
  const sample = samples[index]
  const exportSample = ({ values, id }: Draw['samples'][number]) => ({
    network: { spec: request.spec }, Parameter: values, id,
  })
  function csv() {
    const header = ['id', ...names.flatMap(n => (draw.ranges ? [n, n + ' inf', n + ' sup'] : [n])
      .map(column => '"' + column.replaceAll('"', '""') + '"'))]
    const rows = samples.map(s => [s.id, ...names.flatMap(n => [s.values[n], ...(draw.ranges?.[n] ?? [])])])
    save('samples.csv', [header, ...rows].map(row => row.join(',')).join('\r\n') + '\r\n', 'text/csv')
  }
  function json() {
    const batch = { request, ...draw, samples: samples.map(exportSample) }
    save('samples.json', JSON.stringify(batch, null, 2), 'application/json')
  }
  return (
    <>
      <div className="row spread">
        <h2>Last batch</h2>
        <div className="row">
          {samples.length > 0 && <button className="secondary small" onClick={csv}><Download size={15} />CSV</button>}
          <button className="secondary small" onClick={json}><Download size={15} />Batch JSON</button>
        </div>
      </div>
      <p role="status">
        {modes[request.mode]} · {number(request.ids.length)} IDs checked · {samples.length} samples
      </p>
      <div className="sample-counts">
        {(['compatible', 'excluded', 'unresolved'] as const).map(key => (
          <div key={key}><b>{number(draw[key].length)}</b>{key}</div>
        ))}
      </div>
      {unresolved.length > 0 && <small>Unresolved IDs have no confirmed sample or exclusion.</small>}
      <div className="row spread">
        <details className="sample-ids">
          <summary>Parameter IDs</summary>
          {(['compatible', 'excluded', 'unresolved'] as const).map(key => draw[key].length > 0 &&
            <p key={key}><strong>{key}</strong> <code>{draw[key].join(', ')}</code></p>)}
        </details>
        <button className="text-btn" onClick={() => onCoverage(compatible, excluded, unresolved)}>
          <GitFork size={15} />Show coverage on graph
        </button>
      </div>
      {!sample && request.mode !== 'screen' && <p>No samples returned. Review the bounds and constraints.</p>}
      {sample && (
        <div className="sample-view">
          <div className="row spread">
            <h3>Parameter {sample.id}</h3>
            <div className="row">
              <button className="icon" aria-label="Previous sample" disabled={!index} onClick={() => select(index - 1)}>
                <ChevronLeft size={16} />
              </button>
              <select className="compact" aria-label="Sample" value={index} onChange={e => select(+e.target.value)}>
                {samples.map((s, i) => <option key={i} value={i}>{i + 1} of {samples.length} · ID {s.id}</option>)}
              </select>
              <button className="icon" aria-label="Next sample" disabled={index + 1 === samples.length}
                onClick={() => select(index + 1)}><ChevronRight size={16} /></button>
            </div>
          </div>
          <div className="sample-values" tabIndex={0} aria-label="Continuous parameter values">
            <table>
              <thead><tr><th>Variable</th><th>Value</th>{draw.ranges && <><th>Infimum</th><th>Supremum</th></>}</tr></thead>
              <tbody>{names.map(name => <tr key={name}><th scope="row">{name}</th>
                <td title={String(sample.values[name])}>{Number(sample.values[name].toPrecision(9))}</td>
                {draw.ranges?.[name].map((v, k) => <td key={k} title={String(v)}>{Number(v.toPrecision(9))}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
          {draw.ranges && <small>Each range varies all other free coordinates. Endpoints need not be attainable together or individually.</small>}
          <div className="row">
            <button className="secondary small" onClick={() => save('sample-' + sample.id + '-' + (index + 1) + '.json',
              JSON.stringify(exportSample(sample), null, 2), 'application/json')}><Download size={15} />Sample JSON</button>
            <button className="secondary small" onClick={() => onSelect(sample.id)}>Open in workspace</button>
            <button className="secondary small" onClick={() => onCompute(sample.id, sample.values)}>New computation</button>
          </div>
        </div>
      )}
    </>
  )
}

export default function SamplePanel(props: Props) {
  return <Sampler key={props.result.info.spec} {...props} />
}

function Sampler({ result, id, onSelect, onCompute, onCoverage }: Props) {
  const { spec } = result.info
  const [schema, setSchema] = useState<Schema>()
  const [retry, setRetry] = useState(0)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState<{ request: Request; draw: Draw; revision: number }>()
  const [mode, setMode] = useState<Mode>('representative')
  const [scope, setScope] = useState<Scope>('single')
  const [custom, setCustom] = useState('')
  const [target, setTarget] = useState<number>()
  const [count, setCount] = useState<string>()
  const [seed, setSeed] = useState('0')
  const [lower, setLower] = useState('0.01')
  const [upper, setUpper] = useState('100')
  const [margin, setMargin] = useState('0')
  const [rules, setRules] = useState<Rule[]>([])

  useEffect(() => {
    let active = true
    fail('')
    api<Schema>('sampling/names', { spec })
      .then(data => { if (active) setSchema(data) })
      .catch(e => { if (active) fail(e.message) })
    return () => { active = false }
  }, [spec, retry])

  if (!schema) return error
    ? <div className="alert" role="alert">{error}<button className="secondary small" onClick={() => setRetry(retry + 1)}>Retry</button></div>
    : <p role="status">Loading parameter names…</p>

  const direct = schema.method === 'direct'
  const maxIds = hosted ? (direct ? 8 : 128) : direct ? 64 : 2000
  const maxCount = direct ? 24 : hosted ? 32 : 100
  const row = result.nodes.find(n => n.id === id)!
  const adjacent = row.neighbors
  const neighbor = target != null && adjacent.includes(target) ? target : adjacent[0]
  const pair = mode === 'pair', screen = mode === 'screen', ranges = mode === 'ranges'
  const random = mode === 'random' || mode === 'volume'
  const ids = pair ? [id, neighbor]
    : ranges || scope === 'single' ? [id]
    : scope === 'custom' ? [...new Set(custom.trim().split(/[\s,]+/).map(Number))]
    : result.nodes.filter(n => scope === 'all' || (scope === 'region' ? n.region === row.region : n.kind === row.kind)).map(n => n.id)
  const limit = count ?? String(random ? 10 : Math.min(maxCount, ids.length))
  let invalid = ''
  if (pair && neighbor == null) invalid = 'Choose a parameter with a neighbor in this study.'
  else if (!pair && !ranges && scope === 'custom' && !/^\s*\d+(?:[\s,]+\d+)*\s*$/.test(custom))
    invalid = 'Enter parameter IDs separated by spaces or commas.'
  else if (ids.length > maxIds) invalid = 'Choose at most ' + number(maxIds) + ' IDs per batch.'
  else if (!pair && !ranges && scope === 'custom') {
    const included = new Set(result.nodes.map(n => n.id))
    const outside = ids.find(i => !included.has(i))
    if (outside != null) invalid = 'Parameter ' + outside + ' is outside this study.'
  }
  if (lower && upper && +lower >= +upper) invalid = 'The lower bound must be smaller than the upper bound.'

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || invalid) return
    const request: Request = {
      spec, ids, mode, seed: +seed, count: pair ? 2 : screen ? 1 : +limit,
      lower: +lower, upper: +upper, margin: +margin,
      constraints: rules.map(r => ({ ...r, factor: +r.factor, right: r.right || null })),
    }
    fail('')
    setBusy(true)
    try {
      const draw = await api<Draw>('sampling/draw', request)
      setBatch({ request, draw, revision: (batch?.revision ?? 0) + 1 })
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sample-panel">
      <form className="card" onSubmit={submit} onChange={() => fail('')}>
        <fieldset disabled={busy}>
          <div className="row spread">
            <h2>Sample continuous parameters</h2>
            <small>{direct ? 'Numerical search' : 'Log coordinates'}</small>
          </div>
          <div className="sample-fields">
            <label className="group">Method
              <select aria-label="Sampling method" value={mode} onChange={e => { setMode(e.target.value as Mode); setCount(undefined) }}>
                {Object.entries(modes).map(([key, label]) => ['pair', 'ranges', 'volume'].includes(key) && direct ? null :
                  <option key={key} value={key} disabled={key === 'pair' && !adjacent.length}>{label}</option>)}
              </select>
            </label>
            {pair ? (
              <label className="group">Neighbor of {id}
                <select value={neighbor ?? ''} onChange={e => setTarget(+e.target.value)}>
                  {adjacent.map(i => <option key={i}>{i}</option>)}
                </select>
              </label>
            ) : (
              <label className="group">Selection
                <select aria-label="Sampling selection" disabled={ranges} value={ranges ? 'single' : scope} onChange={e => { setScope(e.target.value as Scope); setCount(undefined) }}>
                  <option value="single">Parameter {id}</option>
                  {row.region != null && <option value="region">Region {row.region}</option>}
                  {row.kind != null && <option value="type">Type {row.kind}</option>}
                  <option value="all">Full study</option>
                  <option value="custom">Custom IDs</option>
                </select>
              </label>
            )}
          </div>
          {!pair && !ranges && scope === 'custom' && (
            <label className="group">Parameter IDs in this study
              <input value={custom} placeholder="27, 47" maxLength={40000} onChange={e => setCustom(e.target.value)} />
            </label>
          )}
          <p>
            {screen ? 'Check feasibility without returning samples.'
              : pair ? 'Sample both sides of the shared face.'
              : ranges ? 'Estimate each coordinate’s infimum and supremum for the selected parameter.'
              : mode === 'volume' ? 'Target uniform log volume over the selected union using hit-and-run and rejection. Draws can be correlated.'
              : mode === 'representative' ? 'Return one sample per compatible ID, up to the batch limit.'
              : direct ? 'Find varied numerical witnesses across compatible IDs. No sampling distribution is assumed.'
              : 'Use hit-and-run in log coordinates, balancing draws across compatible IDs.'}
            {direct && ' Numerical search can leave IDs unresolved.'}
          </p>
          {(!pair && !screen && !ranges || direct) && <div className="sample-fields">
            {!pair && !screen && !ranges && <label className="group">{random ? 'Total samples' : 'Sample limit'}
              <input type="number" min={1} max={maxCount} required value={limit} onChange={e => setCount(e.target.value)} />
            </label>}
            {(random || direct) && <label className="group">Seed
              <input type="number" min={0} max={4294967295} required value={seed} onChange={e => setSeed(e.target.value)} />
            </label>}
          </div>}
          <div className="sample-fields bounds">
            <label className="group">Lower bound
              <input {...bounds} value={lower} onChange={e => setLower(e.target.value)} />
            </label>
            <label className="group">Upper bound
              <input {...bounds} value={upper} onChange={e => setUpper(e.target.value)} />
            </label>
            <label className="group" title="For each native inequality A &lt; B, require ln(B/A) greater than this value.">Min. log slack
              <input type="number" min={0} max={5} required step="any" value={margin} onChange={e => setMargin(e.target.value)} />
            </label>
          </div>
          <Constraints names={schema.names} rules={rules} set={setRules} />
          {(invalid || error) && <p className="alert" role="alert">{invalid || error}</p>}
          <div className="row spread">
            <small>{!invalid && number(ids.length) + (ids.length === 1 ? ' ID selected' : ' IDs selected')}</small>
            <button className="primary" disabled={!!invalid}>
              {busy ? 'Checking…' : screen ? 'Screen parameters' : ranges ? 'Calculate ranges' : 'Draw samples'}
            </button>
          </div>
        </fieldset>
      </form>
      <section className="card sample-output" aria-busy={busy}>
        {batch ? <Batch key={batch.revision} {...batch} names={schema.names}
          onSelect={onSelect} onCompute={onCompute} onCoverage={onCoverage} /> : (
          <>
            <h2>Coverage and samples</h2>
            <p role="status">{busy ? 'Checking the selected parameter IDs…'
              : 'Draw samples to inspect and export continuous values, or screen the selection to map coverage on the parameter graph.'}</p>
          </>
        )}
      </section>
    </div>
  )
}
