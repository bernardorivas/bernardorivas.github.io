import { useEffect, useRef, useState } from 'react'
import { FileUp, LocateFixed, X } from 'lucide-react'
import { api } from './api'
import { locateInReport, parsePoint, reportNames } from './point'
import type { Detail, Point, Result } from './types'
import { number, save } from './types'
import examples from './examples.json'
import mixedPoint from '../examples/mixed-2-49.json'
import './Locate.css'

type Props = {
  spec: string
  initial?: Point
  result?: Result
  offline?: Record<number, Detail>
  onOpen?: (id: number) => void
  onCompute?: (id: number, values: Point) => void
}

export default function Locate(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="secondary small" type="button" onClick={() => setOpen(true)}>
        <LocateFixed size={15} /> Locate sample
      </button>
      {open && <Lookup {...props} close={() => setOpen(false)} />}
    </>
  )
}

function Lookup({ spec, result, initial, offline, onOpen, onCompute, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const [names, setNames] = useState<string[]>([])
  const [text, setText] = useState(initial ? JSON.stringify({ Parameter: initial }, null, 2) : '')
  const [fields, setFields] = useState<Record<string, string>>({})
  const mixed = examples.find(example => example.name === 'Mixed-2')?.spec === spec
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [match, setMatch] = useState<{ id: number; values: Point }>()
  const row = result?.nodes.find(n => n.id === match?.id)
  const reset = () => { setMatch(undefined); setError('') }
  useEffect(() => {
    dialog.current!.showModal()
    if (offline) {
      setNames(reportNames(Object.values(offline)[0]))
      return
    }
    let live = true
    api<{ names: string[] }>('sampling/names', { spec })
      .then(d => { if (live) setNames(d.names) })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [spec, offline])

  function valuesText() {
    const values = Object.fromEntries(names.map(k => [k, fields[k]?.trim() ? Number(fields[k]) : null]))
    return JSON.stringify({ Parameter: values }, null, 2)
  }
  function switchMode(next: boolean) {
    if (next === manual) return
    reset()
    if (!next) setText(valuesText())
    else if (text === valuesText()) { setManual(true); return }
    else if (text.trim()) {
      try {
        const values = parsePoint(text, names, spec)
        setFields(Object.fromEntries(names.map(k => [k, String(values[k])])))
      } catch (e) {
        // A malformed draft must not silently restore an earlier sample.
        setError((e as Error).message + ' Clear the JSON field to start a fresh vector.')
        return
      }
    } else setFields({})
    setManual(next)
  }
  async function read(file: File) {
    reset()
    setBusy(true)
    try {
      if (file.size > 65536) throw Error('Choose a sample JSON file up to 64 KiB.')
      setText(await file.text())
      setManual(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function locate() {
    reset()
    setBusy(true)
    try {
      const values = parsePoint(manual ? valuesText() : text, names, spec)
      const id = offline ? locateInReport(offline, values) : (await api<{ id: number }>('sampling/locate', { spec, values })).id
      setMatch({ id, values })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog ref={dialog} className="lookup" aria-label="Locate sample" onCancel={close}
      onClick={e => { if (e.target === dialog.current) close() }}>
      <div>
        <div className="modal-heading">
          <h2>Locate sample</h2>
          <button className="icon" aria-label="Close" onClick={close}><X size={18} /></button>
        </div>
        <div className="modal-body">
          <p>{offline ? 'Search the ' + number(result!.nodes.length) + ' parameters saved in this report.' :
            'Identify the parameter ID in the full graph of the current network.'} Use positive switching parameters with unit degradation rates.</p>
          <div className="row spread">
            <div className="segmented">
              <button aria-pressed={!manual} disabled={busy} onClick={() => switchMode(false)}>JSON</button>
              <button aria-pressed={manual} disabled={busy || !names.length} onClick={() => switchMode(true)}>Enter values</button>
            </div>
            <input hidden ref={upload} type="file" accept=".json,application/json" onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void read(file)
            }} />
            <button className="text-btn" disabled={busy} onClick={() => upload.current?.click()}>
              <FileUp size={15} /> Load JSON
            </button>
          </div>
          {manual ? (
            <div className="lookup-grid">
              {names.map(k => (
                <label className="group" key={k}><code>{k}</code>
                  <input type="number" step="any" disabled={busy} value={fields[k] ?? ''}
                    onChange={e => { reset(); setFields({ ...fields, [k]: e.target.value }) }} />
                </label>
              ))}
            </div>
          ) : (
            <>
              <textarea aria-label="Sample JSON" value={text} spellCheck={false} maxLength={65536} disabled={busy}
                placeholder={'Paste a DSGRN sample or a map of names to values.\n\n' +
                  JSON.stringify({ Parameter: Object.fromEntries(names.slice(0, 2).map((k, i) => [k, i + 1])) }, null, 2)}
                onChange={e => { reset(); setText(e.target.value) }} />
              <div className="row spread">
                <small>{names.length ? number(names.length) + ' coordinates required. ' : ''}File IDs are ignored.</small>
                {mixed && !text && <button className="text-btn" disabled={busy} onClick={() => {
                  reset()
                  setText(JSON.stringify(mixedPoint, null, 2))
                }}>Use example</button>}
              </div>
            </>
          )}
          {error && <div className="alert" role="alert">{error}</div>}
          {match ? (
            <div className="lookup-match" role="status">
              <b>Parameter #{match.id}</b>
              {row?.region !== undefined && <small>Region {row.region} · Conley–Morse graph type {row.kind}</small>}
              {result && !row && <p>This parameter is outside the current study.</p>}
              <div className="row">
                {row && onOpen && <button className="primary small" onClick={() => { close(); onOpen(match.id) }}>Open result</button>}
                {onCompute && <button className={row ? 'secondary small' : 'primary small'}
                  onClick={() => { close(); onCompute(match.id, match.values) }}>Compute here</button>}
                <button className="text-btn" onClick={() => save('sample-' + match.id + '.json',
                  JSON.stringify({ network: { spec }, Parameter: match.values, id: match.id }, null, 2), 'application/json')}>Save JSON</button>
              </div>
            </div>
          ) : (
            <button className="primary" disabled={busy || !names.length || (!manual && !text.trim())}
              onClick={locate}>{busy ? 'Checking…' : 'Find parameter'}</button>
          )}
        </div>
      </div>
    </dialog>
  )
}
