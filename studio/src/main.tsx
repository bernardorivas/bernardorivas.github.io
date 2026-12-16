import { useState, useEffect, useRef, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import {
  ChevronLeft,
  CircleHelp,
  Clock3,
  Download,
  History,
  Network,
  PanelTop,
  SlidersHorizontal,
  X,
  Check,
  LoaderCircle,
} from 'lucide-react'
import { examples, restore, store } from './network'
import type { Design } from './network'
import type { Config, Info, Job, Result, Detail } from './types'
import { save, duration, number } from './types'
import { api, request, hosted, staticSite, remembersRuns, watchAccess, forgetBrowser } from './api'
import { ExampleReport, Gallery, LocalInstructions, useExampleRoute } from './Pages'
import { templateInfo } from './templateInfo'
import ArchiveView, { type Archive } from './Archive'
import ImportFile from './ImportFile'
import DesignPage from './Design'
import Compute, { defaults, requestConfig } from './Compute'
import Explore from './Explore'
import { saveMorseDiagram } from './morseDiagram'
import Report, { readReport } from './Report'
import './style.css'

type Page = 'Design' | 'Compute' | 'Explore'
const pages: [Page, React.ReactNode][] = [
  ['Design', <Network />],
  ['Compute', <SlidersHorizontal />],
  ['Explore', <PanelTop />],
]
const active = (j?: Job | null) => j?.state === 'running' || j?.state === 'queued'
function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="modal-heading">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </dialog>
  )
}
function App() {
  useEffect(watchAccess, [])
  const [page, setPage] = useState<Page>('Design')
  const [design, setDesign] = useState<Design>(() => restore('draft', examples[0]))
  const [past, setPast] = useState<Design[]>([]),
    [future, setFuture] = useState<Design[]>([])
  const [checked, setChecked] = useState<{ spec: string; info?: Info; error?: string }>()
  const [validationAttempt, retryValidation] = useState(0)
  const [setup, configure] = useState<Config>()
  const [popup, show] = useState<'help' | 'import' | 'export' | 'runs' | 'gallery' | 'local' | null>(null)
  const [archive, setArchive] = useState<{ archive: Archive; name: string }>()
  const [editorRevision, resetEditor] = useState(0)
  const example = useExampleRoute(staticSite)
  const [job, setJob] = useState<Job | null>(null),
    [history, setHistory] = useState<Job[]>([])
  const [result, setResult] = useState<Result>(),
    [detail, setDetail] = useState<Detail>()
  const [exporting, setExporting] = useState(false)
  const cellCounts = useState(false)
  const [refresh, reload] = useState(0)
  const [issue, setIssue] = useState(''),
    [starting, setStarting] = useState(false)
  const info = staticSite
    ? templateInfo(design.spec)
    : checked?.spec === design.spec ? (checked.info ?? null) : null
  const error = checked?.spec === design.spec ? checked.error || '' : ''
  const config = useMemo(
    () =>
      info
        ? setup && setup.spec === design.spec
          ? { ...setup, name: design.name }
          : defaults(design, info)
        : undefined,
    [setup, design, info],
  )
  useEffect(() => {
    store('draft', design)
  }, [design])
  useEffect(() => {
    if (staticSite) return
    let live = true
    const spec = design.spec
    if (!spec.trim()) {
      setChecked(undefined)
      return
    }
    const t = setTimeout(
      () =>
        api<Info>('network', { spec })
          .then((info) => {
            if (live) setChecked({ spec, info })
          })
          .catch((e) => {
            if (live) setChecked({ spec, error: e.message })
          }),
      hosted ? 400 : 160,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [design.spec, validationAttempt])
  function update(d: Design) {
    setPast((v) => [...v.slice(-49), design])
    setFuture([])
    setDesign(d)
  }
  function load(d: Design) {
    update(d)
    configure(undefined)
    setPage('Design')
  }
  function visit(p: Page) {
    if (staticSite && p !== 'Design') {
      show(p === 'Compute' ? 'local' : 'gallery')
      return
    }
    if (p === 'Explore' && !job) {
      show('runs')
      return
    }
    setPage(p)
    setIssue('')
  }
  function openJob(j: Job) {
    show(null)
    setIssue('')
    setResult(undefined)
    setDetail(undefined)
    reload((v) => v + 1)
    setJob(j)
    setPage('Explore')
  }
  useEffect(() => {
    let live = true
    if (popup !== 'runs') return
    const get = () =>
      api<Job[]>('runs')
        .then((r) => {
          if (live) setHistory(r)
        })
        .catch((e) => {
          if (live) setIssue(e.message)
        })
    get()
    const timer = setInterval(get, hosted ? 5000 : 1800)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [popup])
  useEffect(() => {
    if (!job) return
    let live = true
    let timer: number
    async function poll() {
      try {
        const latest = await api<Job>('runs/' + job!.id)
        if (!live) return
        setJob(latest)
        if (active(latest)) timer = window.setTimeout(poll, hosted ? 1000 : 450)
        else if (latest.state === 'completed') {
          const data = await api<Result>('runs/' + latest.id + '/result')
          if (live) setResult(data)
        }
      } catch (e) {
        if (live) setIssue((e as Error).message)
      }
    }
    poll()
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [job?.id, refresh])
  function returnToConfig(c: Config) {
    if (c.spec !== design.spec || c.name !== design.name)
      update({ name: c.name, spec: c.spec, positions: {} })
    configure(c)
    setPage('Compute')
  }
  async function downloadReport() {
    if (!job || exporting) return
    setExporting(true)
    try {
      const res = await request(
        'runs/' + job.id + '/snapshot' + (detail ? '?index=' + detail.id : ''),
      )
      const stem = job.config.name.replace(/[^a-z0-9_-]/gi, '-')
      save(stem + '-Studio.html', await res.text(), 'text/html')
    } catch (e) {
      setIssue((e as Error).message)
    } finally {
      setExporting(false)
      show(null)
    }
  }
  function download(kind: string) {
    const { name, spec } = page === 'Explore' && job ? job.config : design
    const positions = spec === design.spec ? design.positions : {}
    const stem = name.replace(/[^a-z0-9_-]/gi, '-') || 'network'
    if (kind === 'design')
      save(stem + '.json', JSON.stringify({ name, spec, positions }, null, 2), 'application/json')
    if (kind === 'network')
      save(stem + '.txt', spec)
    if (kind === 'csv' && result) {
      const lines = result.nodes.map((n) =>
        [n.id, n.sinks, n.sets, n.kind, n.region, n.neighbors.join(' '), n.essential].join(','),
      )
      save(
        stem + '.csv',
        ['parameter,minimal_nodes,morse_sets,conley_morse_type,region,neighbors,essential', ...lines].join('\r\n'),
        'text/csv',
      )
    }
    if (kind === 'run')
      save(stem + '-run.json', JSON.stringify({ config: job?.config, ...result }), 'application/json')
    if (kind === 'detail' && detail)
      save(stem + '-' + detail.id + '.json', JSON.stringify({ ...detail, network: { name, spec } }, null, 2), 'application/json')
    if (kind === 'svg' && detail?.morse)
      saveMorseDiagram(stem + '-' + detail.id + '.svg', detail.morse, cellCounts[0])
    if (popup !== 'local') show(null)
  }
  if (archive) return <ArchiveView {...archive} onBack={() => setArchive(undefined)} />
  if (example) return <ExampleReport key={example.id} study={example} />
  return (
    <>
      <header className="top">
        <div>
          <button className="brand" aria-label="DSGRN Studio home" onClick={() => visit('Design')}>
            <svg viewBox="0 0 38 38" width="36" height="36" aria-hidden="true">
              <rect width="38" height="38" rx="10" fill="#08796e" />
              <path
                d="M9 24 18 10l11 14-11 4L9 24m9-14v18"
                fill="none"
                stroke="#cefff4"
                strokeWidth="1.65"
              />
              <g fill="white">
                <circle cx="9" cy="24" r="3.1" />
                <circle cx="18" cy="10" r="3.5" />
                <circle cx="29" cy="24" r="3.1" />
              </g>
              <circle cx="18" cy="28" r="3" fill="#8de3d3" />
            </svg>
            DSGRN <span>Studio</span>
          </button>
          {(hosted || staticSite) && (
            <a href="/software/" className="site-link">
              <ChevronLeft size={14} aria-hidden="true" />
              Back to Software
            </a>
          )}
        </div>
        <nav>
          {pages.map(([title, icon]) => (
            <button
              key={title}
              aria-current={page === title ? 'page' : undefined}
              disabled={title === 'Compute' && !staticSite && !info}
              onClick={() => visit(title)}
            >
              {icon}
              {staticSite && title === 'Compute' ? 'Compute locally' : staticSite && title === 'Explore' ? 'Explore examples' : title}
              {title === 'Explore' && active(job) && <i />}
            </button>
          ))}
        </nav>
        <div className="row header-actions">
          {!staticSite && <button className="bare" onClick={() => show('runs')}>
            <History size={17} />
            Runs
          </button>}
          <button className="secondary small" onClick={() => show('export')}>
            <Download size={16} />
            Export
          </button>
          <button
            className="icon"
            aria-label="Studio guide"
            title="Studio guide"
            onClick={() => show('help')}
          >
            <CircleHelp size={19} />
          </button>
        </div>
      </header>
      {issue && (
        <div className="alert spread">
          {issue}
          {page === 'Explore' && job && !result && (
            <button className="text-btn" onClick={() => openJob(job)}>
              Retry
            </button>
          )}
          <button className="icon" onClick={() => setIssue('')}>
            <X size={17} />
          </button>
        </div>
      )}
      {page === 'Design' && (
        <DesignPage
          key={editorRevision}
          design={design}
          update={update}
          load={load}
          info={info}
          error={error}
          onRetry={() => {
            setChecked(undefined)
            retryValidation(n => n + 1)
          }}
          onCompute={() => visit('Compute')}
          onImport={() => show('import')}
          undo={
            past.length
              ? () => {
                  setFuture([design, ...future])
                  setDesign(past.at(-1)!)
                  setPast(past.slice(0, -1))
                }
              : undefined
          }
          redo={
            future.length
              ? () => {
                  setPast([...past, design])
                  setDesign(future[0])
                  setFuture(future.slice(1))
                }
              : undefined
          }
        />
      )}
      {page === 'Compute' &&
        (info && config ? (
          <Compute
            config={config}
            onChange={configure}
            info={info}
            starting={starting}
            onBack={() => visit('Design')}
            onRun={async () => {
              setStarting(true)
              setIssue('')
              try {
                const next = await api<Job>('runs', requestConfig(config))
                if (next.id === job?.id && result) visit('Explore')
                else openJob(next)
              } catch (e) {
                setIssue((e as Error).message)
              } finally {
                setStarting(false)
              }
            }}
          />
        ) : (
          <p className="center">{error || 'Checking network…'}</p>
        ))}
      {page === 'Explore' &&
        job &&
        (result ? (
          <Explore
            key={job.id}
            job={job}
            result={result}
            onDetail={setDetail}
            cellCounts={cellCounts}
            onConfigure={returnToConfig}
          />
        ) : (
          <div className="wait-page">
            <div className="card setup">
              <div className="row">
                {active(job) ? <LoaderCircle className="spin" /> : <Clock3 />}
                <h2>
                  {job.config.name} ·{' '}
                  {active(job) ? job.stage : job.state === 'completed' ? 'Opening results' : job.state}
                </h2>
              </div>
              {active(job) ? (
                <>
                  <progress value={job.done} max={job.total || 1} />
                  <p>
                    {number(job.done)} of {number(job.total)} · {duration(job.elapsed)}
                  </p>
                  <p>Work continues while you design another network. Open Runs to return.</p>
                  <button
                    className="secondary"
                    onClick={() =>
                      api<Job>('runs/' + job.id + '/cancel', {})
                        .then(setJob)
                        .catch((e) => setIssue(e.message))
                    }
                  >
                    Cancel run
                  </button>
                </>
              ) : job.state !== 'completed' ? (
                <>
                  <p>{job.error || 'Computation stopped.'}</p>
                  <button className="primary" onClick={() => returnToConfig(job.config)}>
                    Change settings
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ))}
      {popup === 'import' && (
        <Modal title="Import file" close={() => show(null)}>
          <ImportFile
            current={design}
            onSample={(d, id, point) => {
              const model = d.spec === design.spec ? design : d
              show(null)
              returnToConfig({ ...defaults(model), scope: 'single', seed: id, point })
            }}
            onDesign={d => { load(d); resetEditor(n => n + 1); show(null) }}
            onArchive={(archive, name) => { setArchive({ archive, name }); show(null) }}
          />
        </Modal>
      )}
      {popup === 'local' && (
        <Modal title="Compute locally" close={() => show(null)}>
          <LocalInstructions saveNetwork={() => download('design')} />
        </Modal>
      )}
      {popup === 'gallery' && (
        <Modal title="Explore examples" close={() => show(null)}>
          <Gallery close={() => show(null)} />
        </Modal>
      )}
      {popup === 'runs' && (
        <Modal title="Computation history" close={() => show(null)}>
          {hosted && (
            <section className="run-privacy">
              <p>
                The server keeps runs for up to 7 days.{' '}
                {remembersRuns()
                  ? 'Anyone using this browser profile can reopen them. Export results you want to keep.'
                  : 'Browser storage is unavailable. Export results before closing or reloading this tab.'}
              </p>
              <button className="text-btn" onClick={forgetBrowser}>Forget this browser</button>
            </section>
          )}
          {!history.length ? (
            <p>No saved runs yet. Configure a computation to start your first run.</p>
          ) : (
            history.map((j) => (
              <button
                key={j.id}
                className="history-item"
                onClick={() => {
                  if (j.id === job?.id && result) {
                    show(null)
                    visit('Explore')
                  } else openJob(j)
                }}
              >
                <div>
                  <b>{j.config.name}</b>
                  <small>
                    {j.config.scope}{j.config.point && ' · sample #' + j.config.seed} · F{j.config.level} · {new Date(j.created * 1000).toLocaleString()}
                  </small>
                  <small>{j.config.products.join(', ') || 'Parameter graph'}</small>
                </div>
                <div>
                  {j.state === 'completed' && <Check size={15} />}
                  {j.state}
                  <small>{duration(j.elapsed)}</small>
                </div>
              </button>
            ))
          )}
        </Modal>
      )}
      {popup === 'export' && (
        <Modal title="Export" close={() => show(null)}>
          <div className="export-list">
            <button onClick={() => download('design')}>
              Network and layout <b>JSON</b>
            </button>
            <button onClick={() => download('network')}>
              Network specification <b>TXT</b>
            </button>
            {page === 'Explore' && result && (
              <>
                <button disabled={exporting} onClick={downloadReport}>
                  {exporting ? 'Building interactive report…' : 'Interactive results · Offline'}{' '}
                  <b>HTML</b>
                </button>
                <button onClick={() => download('csv')}>
                  Parameters and neighbors <b>CSV</b>
                </button>
                <button onClick={() => download('run')}>
                  Run summary and shared faces <b>JSON</b>
                </button>
                {detail && (
                  <button onClick={() => download('detail')}>
                    Parameter #{detail.id} · Current view and data <b>JSON</b>
                  </button>
                )}
                {detail?.morse?.svg && (
                  <button onClick={() => download('svg')}>
                    Native Conley–Morse graph <b>SVG</b>
                  </button>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
      {popup === 'help' && (
        <Modal title="Using DSGRN Studio" close={() => show(null)}>
          <h3>Design</h3>
          <p>
            Choose an example or enter a specification. Select the node tool and click the canvas to
            place a variable. Choose an arrow or bar, then click the source and target. Click the same
            node twice for self-regulation. Drag nodes with the pointer tool. Select a node or edge to
            edit or delete it.
          </p>
          <h3>Compute</h3>
          {staticSite && <p>Choose <b>Compute locally</b> to install Studio and run your own studies. Choose <b>Explore</b> to inspect precomputed examples here without installing anything.</p>}
          <p>
            Each index belongs to its exact network specification. Boolean and essential flags change the indexing.
            Start with one parameter or a neighborhood on large networks. A factor varies both logic and
            threshold order of one node. Full matrices require more memory than Conley ranks.
          </p>
          <h3>Explore</h3>
          <p>
            <b>Locate sample</b> accepts named coordinates or DSGRN sampler JSON. Reports search only the saved parameters.
            In the local app, use <b>Compute here</b> to configure a study at that ID. The <b>Sample</b> tab draws points,
            checks constraints and maps compatible IDs on the graph.
          </p>
          <p>
            Drag to pan, scroll to zoom and use the rotation buttons or bracket keys to turn the parameter graph.
            Graph type groups isomorphic directed Conley–Morse graphs with matching Conley ranks.
            Regions are connected components of a type among the selected parameters.
            An essential parameter uses essential logic at every node.
          </p>
          <p>
            Select a Morse vertex to highlight its support in the cubical complex. Choose Show boundary to include the outer layer of cells.
          </p>
          <p>
            Shared faces use the pointwise union of transitions, graded by its own strongly connected
            components. Only endpoints use gradient pruning. The cohomology option uses the
            one-dimensional parameter complex over GF(2).
          </p>
        </Modal>
      )}
    </>
  )
}
const root = createRoot(document.getElementById('root')!)
const data = document.getElementById('studio-data')
if (data?.textContent) {
  root.render(<p className="center">Opening saved results…</p>)
  readReport(data.textContent)
    .then((snapshot) => root.render(<Report {...snapshot} />))
    .catch(() =>
      root.render(
        <p className="center">
          Could not open this report. Try a current browser and verify that the file downloaded fully.
        </p>,
      ),
    )
} else root.render(<App />)
