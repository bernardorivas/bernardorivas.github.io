import { useState } from 'react'
import { Download, Network } from 'lucide-react'
import type { Job, Result, Detail } from './types'
import { save } from './types'
import Explore from './Explore'
import { saveMorseDiagram } from './morseDiagram'

type Snapshot = { job: Job & { initial?: number }; result: Result; details: Record<number, Detail> }

// The report is a copy of the compiled Studio bundle with the data embedded.
// Loading it must never require API access or change the current Studio draft.
export async function readReport(encoded: string): Promise<Snapshot> {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json()
}

export default function Report({ job, result, details, back }: Snapshot & { back?: React.ReactNode }) {
  const [selected, show] = useState<Detail>()
  const cellCounts = useState(false)
  const [network, toggle] = useState(false)
  const { name, spec } = job.config
  const stem = name.replace(/[^a-z0-9_-]/gi, '-') || 'network'
  return (
    <>
      <header className="top report-top">
        <div className="brand">
          <Network size={24} color="#08796e" />
          DSGRN <span>Studio</span>
        </div>
        <span className="report-label">{back ? 'Precomputed example' : 'Saved results'}</span>
        <div className="row">
          {back}
          <button className="secondary small" aria-expanded={network} onClick={() => toggle(!network)}>
            Network
          </button>
          {selected && (
            <button
              className="secondary small"
              onClick={() =>
                save(
                  'parameter-' + selected.id + '.json',
                  JSON.stringify({ ...selected, network: { name, spec } }, null, 2),
                  'application/json',
                )
              }
            >
              <Download size={14} />
              Parameter JSON
            </button>
          )}
          {selected?.morse?.svg && (
            <button
              className="secondary small"
              onClick={() => saveMorseDiagram('graph-' + selected.id + '.svg', selected.morse!, cellCounts[0])}
            >
              <Download size={14} />
              SVG
            </button>
          )}
        </div>
      </header>
      {network && (
        <section className="report-header">
          <pre>{job.config.spec}</pre>
          <div className="row">
            <button className="secondary small" onClick={() => save(stem + '.json', JSON.stringify({ name, spec }), 'application/json')}>
              <Download size={14} /> Network JSON
            </button>
            <button className="secondary small" onClick={() => save(stem + '-run.json', JSON.stringify({ config: job.config, ...result }), 'application/json')}>
              <Download size={14} /> Run summary JSON
            </button>
          </div>
        </section>
      )}
      <Explore job={job} result={result} cellCounts={cellCounts} onDetail={show} offline={details} initial={job.initial} />
    </>
  )
}
