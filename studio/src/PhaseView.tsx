import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import type { Field } from './types'
import './PhaseView.css'
import PlanePlot, { morseColor } from './PlanePlot'
import CubeScene from './CubeScene'
import type { Morse } from './types'
import type { Clip } from './fieldCuts'
import { induced, inside, projection, section } from './fieldCuts'
import { bestSlice, supportCells } from './fieldGeometry'

export { morseColor }

type Props = {
  field: Field
  morse?: Morse
  showBoundary: boolean
  setShowBoundary: (show: boolean) => void
  selected: number | null
  onSelect: (id: number | null) => void
  names: string[]
  onSlice?: (axes: number[], fixed: number[]) => Promise<boolean>
  busy: boolean
}

const range = (n: number) => Array.from({ length: n }, (_, k) => k)

function Selector({
  label,
  title,
  values,
  value,
  change,
  disabled,
}: {
  label: string
  title: string
  values: string[]
  value: number
  disabled?: boolean
  change: (n: number) => void
}) {
  return (
    <label title={title}>
      {label}
      <select disabled={disabled} aria-label={title} value={value} onChange={(event) => change(Number(event.target.value))}>
        {values.map((s, i) => (
          <option key={i} value={i}>
            {s}
          </option>
        ))}
      </select>
      <ChevronDown size={12} aria-hidden />
    </label>
  )
}

type Mode = 'plane' | 'cube' | 'gallery' | 'project2' | 'project3'
type View = { mode: Mode; axes: number[]; fixed: number[] }
const projecting = (mode: Mode) => mode === 'project2' || mode === 'project3'
const spatial = (mode: Mode) => mode === 'cube' || mode === 'project3'
const widthOf = (mode: Mode) => spatial(mode) || mode === 'gallery' ? 3 : 2
const coordinates = (size: number, boundary: boolean) => range(size).filter(i => boundary || (i > 0 && i < size - 1))

function axesFor(axes: number[], dimension: number, width: number) {
  return [...axes, ...range(dimension).filter(k => !axes.includes(k))].slice(0, width)
}

export default function PhaseView({ field, morse, selected, onSelect, names, onSlice, busy, showBoundary, setShowBoundary }: Props) {
  const { shape } = field
  const dimension = shape.length
  const complete = !field.sliced || !!field.volume
  const locked = !complete && !onSlice
  const [view, setView] = useState<View>(() => {
    const mode = dimension >= 3 && (complete || field.axes.length === 3) ? 'cube' : 'plane'
    return { mode, axes: axesFor(field.axes, dimension, widthOf(mode)), fixed: field.fixed }
  })
  const { mode, axes, fixed } = view
  const lastDepth = useRef(axes[2])
  const [arrows2, setArrows2] = useState(true)
  const [arrows3, setArrows3] = useState(!morse?.vertices.length)
  const [clip, setClip] = useState<Clip>()
  const [hover, setHover] = useState<Field['cells'][number] | null>(null)
  const [message, say] = useState('')
  const support = useMemo(() => dimension > 2 ? supportCells(field, morse) : [], [field, morse, dimension])
  const projected = useMemo(() => projecting(mode) ? projection(support, axes, shape, showBoundary, selected) : undefined,
    [mode, support, axes, shape, showBoundary, selected])
  const cut = useMemo(() => projected ?? section(field, morse, axes, fixed, showBoundary, clip),
    [projected, field, morse, axes, fixed, showBoundary, clip])
  const layers = useMemo(() => mode === 'gallery' ? coordinates(shape[axes[2]], showBoundary).map(level => ({
    level, plane: induced(cut, coords => coords[axes[2]] === level),
  })) : [], [mode, shape, axes, showBoundary, cut])
  const active = hover && cut.cells.includes(hover) ? hover : null
  const visible = selected !== null && cut.cells.some(c => c.morse === selected)
  const hidden = selected !== null && !showBoundary && !visible &&
    !support.some(c => c.morse === selected && inside(c.coords, shape))
  const width = widthOf(mode)
  const showArrows = !projected && (spatial(mode) ? arrows3 : arrows2)

  async function change(next: View, notice = '') {
    setHover(null)
    if (!complete && !projecting(next.mode)) {
      if (locked) next = { mode: field.axes.length === 3 ? 'cube' : 'plane', axes: field.axes, fixed: field.fixed }
      else if (!await onSlice!(next.axes, next.fixed)) return
    }
    if (next.axes !== axes) setClip(undefined)
    if (next.axes.length === 3) lastDepth.current = next.axes[2]
    say(notice)
    setView(next)
  }
  function setMode(next: Mode) {
    const order = lastDepth.current === undefined || axes.includes(lastDepth.current) ? axes : [...axes, lastDepth.current]
    change({ mode: next, axes: axesFor(order, dimension, widthOf(next)), fixed })
  }
  function setAxis(i: number, k: number) {
    const next = [...axes]
    const duplicate = axes.indexOf(k)
    if (duplicate >= 0) next[duplicate] = axes[i]
    next[i] = k
    change({ ...view, axes: next })
  }
  function setLevel(k: number, v: number) {
    const next = mode === 'gallery' && k === axes[2] ? { mode: 'plane' as const, axes: axes.slice(0, 2) } : view
    change({ ...next, fixed: fixed.map((old, j) => k === j ? v : old) })
  }
  function find(goal: 'sets' | 'support' | 'separation' | 'transitions', second: number | null = null) {
    let limited = false
    const best = bestSlice(support, shape, width, showBoundary, goal, selected, second, field, () => { limited = true })
    if (limited) {
      say('This search exceeds the display budget. Choose the axes manually.')
      return
    }
    if (!best) {
      say(goal === 'separation' ? 'No shared ' + width + 'D slice for M' + selected + ' and M' + second + ' with these boundary settings.'
        : 'No matching slice with these boundary settings.')
      return
    }
    const summary = goal === 'separation' ? 'M' + selected + ' and M' + second + ' · minimum grid distance ' + best.score :
      goal === 'support' ? best.score + (best.score === 1 ? ' cell' : ' cells') + ' of M' + selected + ' in this slice' : ''
    change({ mode, axes: best.axes, fixed: best.fixed }, summary)
  }
  // Only a new Morse selection should move the view. Manual cuts remain under user control.
  const previous = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (previous.current === selected) return
    previous.current = selected
    say('')
    if (selected === null || visible || projected || locked || busy || dimension <= 2) return
    if (clip) setClip(undefined)
    if (dimension > width && !hidden) find('support')
  }, [selected])

  const common = { shape, names, selected, onSelect, showArrows, showBoundary, onHover: setHover }
  const showAxes = dimension > 2 && (mode !== 'cube' || dimension > 3)
  const search = !locked && !projected && mode !== 'gallery' && width < dimension && (complete || support.length > 0)
  const nTransitions = layers.length ? layers.reduce((sum, l) => sum + l.plane.edges.length, 0) : cut.edges.length
  return (
    <div className="phase-view" aria-busy={busy}>
      {dimension > 2 && <>
        <fieldset className="phase-controls" disabled={busy} aria-label="Cubical complex view">
          <label>
            <select aria-label="View mode" value={mode} onChange={e => setMode(e.target.value as Mode)}>
              {(!locked || field.axes.length === 3) && <option value="cube">{dimension === 3 ? '3D complex' : '3D slice'}</option>}
              {(!locked || field.axes.length === 2) && <option value="plane">{locked ? 'Saved slice' : '2D slice'}</option>}
              {complete && <option value="gallery">Parallel slices</option>}
              {!!support.length && <option value="project2">2D projection</option>}
              {dimension > 3 && !!support.length && <option value="project3">3D projection</option>}
            </select>
            <ChevronDown size={12} aria-hidden />
          </label>
          {showAxes && axes.map((k, i) =>
            <Selector key={i} label={i === 2 && mode === 'gallery' ? 'Layers' : 'xyz'[i]}
              title={['Horizontal axis', 'Vertical axis', mode === 'gallery' ? 'Layer axis' : 'Depth axis'][i]}
              values={names} value={k} change={v => setAxis(i, v)} disabled={locked && !projected} />)}
          {search && (
            <label>
              <select aria-label="Find slice" value="" onChange={e => {
                const value = e.target.value
                if (value === 'sets' || value === 'support' || value === 'transitions') find(value)
                else if (value) find('separation', Number(value))
              }}>
                <option value="" disabled>Find slice…</option>
                {!!support.length && <option value="sets">Most Morse sets</option>}
                {complete && <option value="transitions">Most transitions</option>}
                {selected !== null && <>
                  <option value="support">Most cells of M{selected}</option>
                  {morse?.vertices.filter(v => v.id !== selected).map(v =>
                    <option value={v.id} key={v.id}>Separate M{selected} and M{v.id}</option>)}
                </>}
              </select>
              <ChevronDown size={12} aria-hidden />
            </label>
          )}
          {mode === 'cube' && (
            <label>
              <select aria-label="Clip along axis" value={clip?.axis ?? ''} onChange={e => {
                const axis = Number(e.target.value)
                setClip(e.target.value === '' ? undefined : { axis, value: Math.floor(shape[axis] / 2), side: 'below' })
                say('')
              }}>
                <option value="">No clipping</option>
                {axes.map(k => <option value={k} key={k}>Clip {names[k]}</option>)}
              </select>
              <ChevronDown size={12} aria-hidden />
            </label>
          )}
        </fieldset>
        {!projected && (width < dimension || clip) && (
          <fieldset className="phase-levels" disabled={busy || locked} aria-label="Cubical complex slice">
            {shape.map((n, k) => axes.includes(k) ? null : !complete ? (
              <Selector key={k} label={names[k]} title={'Fixed ' + names[k]} values={range(n).map(String)}
                value={fixed[k]} change={v => setLevel(k, v)} />
            ) : (
              <label key={k}>
                {names[k]}
                <input type="range" aria-label={'Fixed ' + names[k]} min={0} max={n - 1}
                  value={fixed[k]} onChange={e => setLevel(k, Number(e.target.value))} />
                <output>{fixed[k]}</output>
              </label>
            ))}
            {clip && <label>
              <button type="button" title="Reverse clipping direction" onClick={() =>
                setClip({ ...clip, side: clip.side === 'below' ? 'above' : 'below' })}>
                {names[clip.axis]} {clip.side === 'below' ? '≤' : '≥'}
              </button>
              <input type="range" aria-label="Clipping plane" min={0} max={shape[clip.axis] - 1}
                value={clip.value} onChange={e => setClip({ ...clip, value: Number(e.target.value) })} />
              <output>{clip.value}</output>
            </label>}
          </fieldset>
        )}
        {projected && <div className="phase-note">Morse support · Darker colors mark higher counts. Split cells contain several sets.</div>}
        {message && <div role="status" className="phase-note">{message}</div>}
      </>}
      {mode === 'gallery' ? (
        <div className="phase-gallery">
          {layers.map(({ level, plane }) => (
            <div key={level} className="phase-layer">
              <button title="Open this slice" onClick={() => setLevel(axes[2], level)}>{names[axes[2]]} = {level}</button>
              <PlanePlot {...common} cut={plane} axes={axes.slice(0, 2)} active={active} />
            </div>
          ))}
        </div>
      ) : spatial(mode) ? (
        <CubeScene {...common} {...cut} axes={axes} color={morseColor} weights={projected?.weights} />
      ) : (
        <PlanePlot {...common} cut={cut} axes={axes} active={active} projected={projected} />
      )}
      <div className="phase-status">
        {busy ? <span>Loading slice…</span> : active ? (
          <span>
            {projected
              ? '(' + axes.map(k => active.coords[k]).join(', ') + ') · ' + projected.weights.get(active.id) + ' support cells'
              : 'Cell ' + active.id + ' · (' + active.coords.join(', ') + ') · Grade ' + active.grade}
            {active.morse !== null && <b> · M{active.morse}</b>}
          </span>
        ) : selected !== null ? (
          <button type="button" onClick={() => onSelect(null)} aria-label="Clear Morse selection">
            <i style={{ background: morseColor(selected) }} />
            Morse set {selected}
            {!visible && (hidden ? ' hidden at boundary' : clip ? ' outside view' : ' outside slice')} <X size={13} />
          </button>
        ) : projected ? (
          <span>{projected.total.toLocaleString('en-US')} support cells · {projected.size} occupied bins</span>
        ) : !cut.cells.length ? (
          <span>Empty cut. Adjust coordinates or show the boundary.</span>
        ) : (
          <span>{cut.cells.length} cells · {nTransitions} transitions</span>
        )}
        <label>
          <input type="checkbox" aria-label="Show boundary" checked={showBoundary} onChange={e => {
            setHover(null)
            say('')
            setShowBoundary(e.target.checked)
          }} />
          Show boundary
        </label>
        {!projected && <label>
          <input type="checkbox" aria-label="Arrows" checked={showArrows}
            onChange={e => (spatial(mode) ? setArrows3 : setArrows2)(e.target.checked)} />
          Arrows
        </label>}
      </div>
    </div>
  )
}
