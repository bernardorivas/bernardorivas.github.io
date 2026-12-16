import { useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import type { Archive } from './Archive'
import type { Design } from './network'
import { readDesignFile } from './designFile'
import { api, staticSite } from './api'
import { parsePoint } from './point'
import type { Point } from './types'

type Props = {
  current: Design
  onSample: (network: Design, id: number, point: Point) => void
  onDesign: (design: Design) => void
  onArchive: (archive: Archive, name: string) => void
}

export default function ImportFile({ current, onSample, onDesign, onArchive }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [choice, setChoice] = useState<Awaited<ReturnType<typeof readDesignFile>>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load(file: File) {
    setChoice(undefined)
    setError('')
    setBusy(true)
    try {
      const parsed = await readDesignFile(file)
      if (!input.current) return
      if (parsed.sample || parsed.topology || (parsed.design && parsed.archive)) setChoice(parsed)
      else if (parsed.design) onDesign(parsed.design)
      else if (parsed.archive) onArchive(parsed.archive, parsed.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read this file.')
    } finally {
      setBusy(false)
    }
  }

  async function locate() {
    if (!choice?.sample) return
    setBusy(true)
    setError('')
    try {
      const design = choice.design ?? current
      const { spec } = design
      const { names } = await api<{ names: string[] }>('sampling/names', { spec })
      const values = parsePoint(JSON.stringify(choice.sample), names, spec)
      const { id } = await api<{ id: number }>('sampling/locate', { spec, values })
      if (input.current) onSample(design, id, values)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="run-privacy">Choose a network (.txt or .dsgrn), a Studio JSON file, a parameter sample or a DSGRN database up to 16 MiB.</p>
      <input type="file" hidden ref={input} accept=".txt,.dsgrn,.json" disabled={busy} onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void load(file)
      }} />
      <button className="secondary" disabled={busy} onClick={() => input.current?.click()}>
        <FileUp size={16} /> {busy ? 'Reading file…' : 'Choose file'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {choice && (
        <>
          <h3 style={{ overflowWrap: 'anywhere' }}>{choice.name}</h3>
          {choice.sample && (
            <p>{staticSite ? 'Use Locate sample inside an example or run the local app to compute a new parameter.' :
              'Locate this sample in ' + (choice.design ? 'the included network' : 'the current network, ' + current.name) + '.'}</p>
          )}
          {choice.archive && <p>Open the saved parameter graph in read-only mode or edit the network separately.</p>}
          {choice.topology && (
            <p className="alert" role="alert">
              This file only specifies signed interactions. Editing starts with a product of inputs at each node. Check the grouping and set the essential and Boolean flags before computing.
            </p>
          )}
          <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
            {choice.sample && !staticSite && !choice.topology && (
              <button className="primary" disabled={busy} onClick={locate}>Locate sample</button>
            )}
            {choice.archive && <button className="primary" onClick={() => onArchive(choice.archive!, choice.name)}>Open graph</button>}
            {choice.design && <button className="secondary" onClick={() => onDesign(choice.design!)}>Edit network</button>}
          </div>
        </>
      )}
    </>
  )
}
