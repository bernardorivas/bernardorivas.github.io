import { useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  Clipboard,
  FileUp,
  Info as Help,
  Pencil,
  Plus,
  Save,
} from 'lucide-react'
import { Canvas, MiniNetwork } from './Canvas'
import { connections, examples, parse, setFlag, restore, store } from './network'
import { number } from './types'
import { hosted, staticSite } from './api'
import type { Design } from './network'
import type { Info } from './types'

type Props = {
  design: Design
  update: (d: Design) => void
  load: (d: Design) => void
  info: Info | null
  error: string
  onRetry: () => void
  onCompute: () => void
  onImport: () => void
  undo?: () => void
  redo?: () => void
}
export default function DesignPage({ design, update, load, info, error, onRetry, onCompute, onImport, undo, redo }: Props) {
  const [saved, setSaved] = useState<Design[]>(() => restore('saved', []))
  const [rename, setRename] = useState(false),
    [help, setHelp] = useState(false),
    [copied, setCopied] = useState(false)
  const [revision, setRevision] = useState(0)
  const nodes = parse(design.spec),
    edges = connections(nodes)
  const savedHere = saved.some((d) => JSON.stringify(d) === JSON.stringify(design))
  function saveCopy() {
    const next = [design, ...saved.filter((d) => d.name !== design.name)]
    setSaved(next)
    store('saved', next)
  }
  function loadChoice(d: Design) {
    setRename(false)
    setRevision(v => v + 1)
    load(d)
  }
  function entry(d: Design) {
    return (
      <button
        key={d.name}
        className="template"
        aria-pressed={design.name === d.name && design.spec === d.spec}
        onClick={() => loadChoice(d)}
      >
        <MiniNetwork spec={d.spec} />
        <span>{d.name}</span>
      </button>
    )
  }
  function setSpec(spec: string) {
    update({ ...design, spec })
  }
  function flagCell(flag: 'E' | 'B', index?: number) {
    const key = flag === 'E' ? 'essential' : 'boolean'
    const checked = index === undefined ? nodes.every(n => n[key]) : nodes[index][key]
    const partial = index === undefined && !checked && nodes.some(n => n[key])
    const label = (index === undefined ? 'All nodes' : nodes[index].name) + ' ' + key
    return (
      <td>
        <label title={label}>
          <input type="checkbox" aria-label={label} checked={checked}
            ref={input => { if (input) input.indeterminate = partial }}
            onChange={e => setSpec(setFlag(design.spec, index === undefined ? null : nodes[index].name, flag, e.target.checked))} />
        </label>
      </td>
    )
  }
  return (
    <div className="design-page">
      <aside className="library">
        <div className="library-top">
          <h2>Networks</h2>
          <button
            className="small primary"
            onClick={() => loadChoice({ name: 'Untitled', spec: '', positions: {} })}
          >
            <Plus size={16} />
            New
          </button>
        </div>
        <button className="secondary small import-file" title="Import JSON, TXT or DSGRN" onClick={onImport}>
          <FileUp size={16} /> Import file
        </button>
        <div className="eyebrow">Examples</div>
        <div className="entries">{examples.map(entry)}</div>
        {!!saved.length && (
          <>
            <div className="eyebrow">Saved locally</div>
            <div className="entries">{saved.map(entry)}</div>
          </>
        )}
      </aside>
      <section className="designer">
        <div className="design-head">
          <div className="title-block">
            {rename ? (
              <input
                className="name-input"
                aria-label="Network name"
                autoFocus
                onFocus={(e) => e.target.select()}
                maxLength={96}
                value={design.name}
                onChange={(e) => update({ ...design, name: e.target.value })}
                onBlur={() => {
                  if (!design.name.trim()) update({ ...design, name: 'Untitled' })
                  setRename(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
            ) : (
              <button className="edit-name" title="Rename network" onClick={() => setRename(true)}>
                <h1>{design.name}</h1>
                <Pencil size={15} />
              </button>
            )}
            <span>
              {nodes.length} {nodes.length === 1 ? 'node' : 'nodes'} <em>·</em> {edges.length}{' '}
              {edges.length === 1 ? 'interaction' : 'interactions'}
            </span>
          </div>
          <button className="secondary small" title="Save in this browser" disabled={savedHere} onClick={saveCopy}>
            {savedHere ? <Check size={15} /> : <Save size={15} />}
            {savedHere ? 'Saved' : 'Save here'}
          </button>
        </div>
        <Canvas key={revision} design={design} onChange={update} undo={undo} redo={redo} />
      </section>
      <aside className="inspector">
        <div className="inspector-scroll">
          <section>
            <div className="row spread">
              <h2>Network specification</h2>
              <button
                className="icon"
                aria-label="Copy specification"
                title="Copy specification"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(design.spec)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1600)
                  } catch {
                    document.querySelector('textarea')?.select()
                  }
                }}
              >
                {copied ? <Check size={16} /> : <Clipboard size={16} />}
              </button>
            </div>
            <div className="code-editor">
              <div className="line-nos" aria-hidden>
                {design.spec.split('\n').map((_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <textarea
                aria-label="Network specification"
                spellCheck={false}
                maxLength={16384}
                wrap="off"
                rows={Math.max(3, Math.min(8, design.spec.split('\n').length))}
                value={design.spec}
                onChange={(e) => setSpec(e.target.value)}
                onScroll={(e) => {
                  e.currentTarget.previousElementSibling!.scrollTop = e.currentTarget.scrollTop
                }}
                placeholder="X : ~Y&#10;Y : X"
              />
            </div>
            <div className="message-row">
              {error ? (
                <span className="invalid">
                  <CircleAlert size={14} />
                  {error}
                  {hosted && <button className="text-btn" onClick={onRetry}>Retry</button>}
                </span>
              ) : info ? (
                <span className="valid">
                  <CircleCheck size={14} />
                  Valid network
                </span>
              ) : (
                <span>{!design.spec ? 'Enter a network' : staticSite ? 'Validate in local Studio' : 'Checking…'}</span>
              )}
              <button className="text-btn" onClick={() => setHelp(!help)}>
                <Help size={14} />
                Syntax
              </button>
            </div>
            {hosted && <small>Studio sends the specification to the server for validation as you edit.</small>}
            {help && (
              <div className="hint">
                Define one node per line. Use <code>~Y</code> for repression, <code>(A)(B)</code> for a
                product and <code>(A + B)</code> for a sum. Append <code>: E</code> for essential logic,
                <code> : B</code> for Boolean logic or <code> : BE</code> for both.
              </div>
            )}
          </section>
          {nodes.length > 0 && (
            <section>
              <table className="factors" aria-label="Node settings">
                <thead>
                  <tr>
                    <th scope="col">Node</th>
                    {info && <><th scope="col" title="Logic choices">Logic</th><th scope="col" title="Threshold orders">Orders</th></>}
                    <th scope="col">Essential</th>
                    <th scope="col">Boolean</th>
                  </tr>
                </thead>
                <tbody>
                  {nodes.map((n, i) => (
                    <tr key={n.name}>
                      <th scope="row" title={n.name}>{n.name}</th>
                      {info && <><td>{number(info.factors[i].logic)}</td><td>{number(info.factors[i].order)}</td></>}
                      {flagCell('E', i)}{flagCell('B', i)}
                    </tr>
                  ))}
                </tbody>
                {nodes.length > 1 && <tfoot>
                  <tr>
                    <th scope="row" colSpan={info ? 3 : 1}>All nodes</th>
                    {flagCell('E')}{flagCell('B')}
                  </tr>
                </tfoot>}
              </table>
            </section>
          )}
          {info && <section className="totals">
            <div className="count-panel">
              <div className="spread">Parameters <strong>{number(info.size)}</strong></div>
              <div className="counts">
                <span>Domains <b>{number(info.boxes)}</b></span>
                <span>Cubical cells <b>{number(info.cells)}</b></span>
              </div>
            </div>
          </section>}
        </div>
        {!staticSite && <div className="next-step">
          <button className="primary" disabled={!info} onClick={onCompute}>
            Configure computation <ArrowRight size={18} />
          </button>
        </div>}
      </aside>
    </div>
  )
}
