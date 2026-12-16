import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, Download, ExternalLink } from 'lucide-react'
import Report, { readReport } from './Report'

const studies = [
  { id: 'mixed-2', name: 'Mixed-2', summary: 'All 1,600 parameters and 5,600 edges, with connection matrices and sheaf cohomology.' },
  { id: 'repressilator', name: 'Repressilator', summary: 'Rotate the three-dimensional complex and inspect parallel slices through a Morse set.' },
  { id: 'emt-6d', name: 'EMT 6D', summary: 'Explore 2D and 3D slices and project Morse sets for parameters 0 and 5,390,784.' },
]

function currentStudy() {
  return studies.find(study => location.hash === '#' + study.id)
}

export function useExampleRoute(enabled: boolean) {
  const [study, select] = useState(() => enabled ? currentStudy() : undefined)
  useEffect(() => {
    if (!enabled) return
    const update = () => select(currentStudy())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [enabled])
  return study
}

export function Gallery({ close }: { close: () => void }) {
  return (
    <>
      <p>Open an interactive study in this browser. Your current design stays in the editor.</p>
      {studies.map(study => (
        <button
          className="history-item"
          key={study.id}
          data-example={study.id}
          onClick={() => { close(); location.hash = study.id }}
        >
          <span><b>{study.name}</b><small>{study.summary}</small></span>
          <ArrowRight size={18} />
        </button>
      ))}
    </>
  )
}

export function ExampleReport({ study }: { study: typeof studies[number] }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof readReport>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const response = await fetch(import.meta.env.BASE_URL + 'examples/' + study.id + '.b64', {
        credentials: 'omit', redirect: 'error', signal: controller.signal,
      })
      if (!response.ok) throw Error()
      const snapshot = await readReport(await response.text())
      if (!controller.signal.aborted) setData(snapshot)
    }
    load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [study])
  const back = (
    <button className="secondary small" onClick={() => { location.hash = '' }}>
      <ChevronLeft size={14} /> Back to editor
    </button>
  )
  if (data) return <Report {...data} back={back} />
  return (
    <div className="wait-page">
      <div className="card setup">
        <p role="status">{failed ? 'Could not load this study. Check your connection and use a current browser.' : 'Opening ' + study.name + '…'}</p>
        {back}
      </div>
    </div>
  )
}

export function LocalInstructions({ saveNetwork }: { saveNetwork: () => void }) {
  return (
    <div className="local-instructions">
      <p>Studio uses your computer for new computations. Your designs and saved results stay on this computer.</p>
      <h3>1. Download and extract Studio</h3>
      <p>Use macOS, Linux or Windows with WSL. Install Python 3.12, Git, a C++ compiler and Graphviz. See INSTALL.md in the ZIP for setup details.</p>
      <a className="primary" href={import.meta.env.BASE_URL + 'DSGRN-Studio.zip'} download>
        <Download size={16} /> Download Studio for local use
      </a>
      <h3>2. Start Studio</h3>
      <p>In the extracted DSGRN-Studio folder, run <code>python3.12 start.py</code>. The first run downloads and builds the libraries. Keep the terminal open.</p>
      <h3>3. Open your network</h3>
      <p>Download your network, then choose <b>Import file</b> in local Studio to restore its logic and layout.</p>
      <div className="row">
        <button className="secondary" onClick={saveNetwork}><Download size={16} />Network JSON</button>
        <a className="secondary" href="http://127.0.0.1:3000/" target="_blank" rel="noopener noreferrer">
          Open local Studio <ExternalLink size={15} />
        </a>
      </div>
    </div>
  )
}
