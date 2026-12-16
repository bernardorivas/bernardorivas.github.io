import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import type { Field } from './types'
import './PhaseView.css'

type Props = {
  field: Field
  showBoundary: boolean
  setShowBoundary: (show: boolean) => void
  selected: number | null
  onSelect: (id: number | null) => void
  names: string[]
  onSlice?: (axes: [number, number], fixed: number[]) => void
  busy: boolean
}

// Keep PlotMorseGraph's color cycle indexed by display ID, independent of SCC grade.
const palette = [
  '#1f77b4',
  '#e6550d',
  '#31a354',
  '#d62728',
  '#9467bd',
  '#8c564b',
  '#e377c2',
  '#7f7f7f',
  '#bcbd22',
  '#80b1d3',
  '#ffffb3',
  '#fccde5',
  '#b3de69',
  '#fdae6b',
  '#6a3d9a',
  '#c49c94',
  '#fb8072',
  '#dbdb8d',
  '#bc80bd',
  '#ffed6f',
  '#637939',
  '#c5b0d5',
  '#636363',
  '#c7c7c7',
  '#8dd3c7',
  '#b15928',
  '#e8cb32',
  '#9e9ac8',
  '#74c476',
  '#ff7f0e',
  '#9edae5',
  '#90d743',
  '#e7969c',
  '#17becf',
  '#7b4173',
  '#8ca252',
  '#ad494a',
  '#8c6d31',
  '#a55194',
  '#00cc49',
]
export const morseColor = (id: number) => palette[id % palette.length]

// PlotMorseSets alternates thin threshold cells with double-width domains.
const boundary = (k: number) => Math.floor((3 * k) / 2)
const center = (k: number) => (boundary(k) + boundary(k + 1)) / 2
const range = (n: number) => Array.from({ length: n }, (_, k) => k)

// Keep the original coordinate parity when cropping the thin outer layer.
function displayAxis(n: number, showBoundary: boolean) {
  const inset = showBoundary ? 0 : 1
  const ticks = range(n - 2 * inset).map(i => i + inset)
  const start = boundary(inset)
  return { ticks, lines: [...ticks, n - inset], start, length: boundary(n - inset) - start }
}

function plane(field: Field, axes: Field['axes'], fixed: number[], showBoundary: boolean) {
  const [x, y] = axes
  const hidden = new Set<number>()
  const cells = field.cells.filter(({ coords, morse }) => {
    if (!coords.every((value, k) => k === x || k === y || value === fixed[k])) return false
    // PlotMorseSets excludes top cells with a face incident to the fringe in any dimension.
    // The API has already removed the fringe itself from field.shape.
    if (showBoundary || coords.every((value, k) => value > 0 && value < field.shape[k] - 1)) return true
    if (morse !== null) hidden.add(morse)
    return false
  })
  const byId = new Map(cells.map((cell) => [cell.id, cell]))
  const edges = field.edges.filter(([a, b]) => byId.has(a) && byId.has(b))
  const directed = new Set(edges.map(([a, b]) => a + ':' + b))
  const arrows = edges.flatMap(([a, b]) => {
    const double = directed.has(b + ':' + a)
    if (a > b && double) return []
    const u = byId.get(a)!.coords
    const v = byId.get(b)!.coords
    const dx = v[x] - u[x]
    const dy = (u[y] ?? 0) - (v[y] ?? 0)
    // Arrows cross the actual shared face, offset from the midpoint of the centers.
    return [
      {
        x: dx ? boundary(Math.max(u[x], v[x])) : center(u[x]),
        y: dy ? boundary(Math.max(u[y], v[y])) : center(u[y] ?? 0),
        angle: (Math.atan2(dy, dx) * 180) / Math.PI,
        double,
        loop: a === b,
      },
    ]
  })
  // Each visible Morse set has one keyboard stop, regardless of its size.
  const stops = new Map<number, number>()
  for (const { id, morse } of cells) {
    if (morse !== null && !stops.has(morse)) stops.set(morse, id)
  }
  return { cells, byId, stops, hidden, arrows, transitions: edges.length }
}

function Selector({
  label,
  title,
  values,
  value,
  change,
}: {
  label: string
  title: string
  values: string[]
  value: number
  change: (n: number) => void
}) {
  return (
    <label title={title}>
      {label}
      <select aria-label={title} value={value} onChange={(event) => change(Number(event.target.value))}>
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

export default function PhaseView({ field, selected, onSelect, names, onSlice, busy, showBoundary, setShowBoundary }: Props) {
  const { shape } = field
  const [projection, setProjection] = useState<Pick<Field, 'shape' | 'axes' | 'fixed'> | null>(null)
  const { axes, fixed } = !field.sliced && projection?.shape === shape ? projection : field
  const [x, y] = axes
  const [showArrows, setShowArrows] = useState(true)
  const [hover, setHover] = useState<number | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 400, height: 300 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect))
    observer.observe(plot.current!)
    return () => observer.disconnect()
  }, [])

  function change(next: Field['axes'], coords: number[]) {
    setHover(null)
    if (field.sliced) onSlice?.(next, coords)
    else setProjection({ shape, axes: next, fixed: coords })
  }

  function setAxis(i: number, k: number) {
    const next: Field['axes'] = [...axes]
    if (k === axes[1 - i]) next[1 - i] = axes[i]
    next[i] = k
    change(next, fixed)
  }

  const { cells, byId, stops, hidden, arrows, transitions } = useMemo(
    () => plane(field, axes, fixed, showBoundary),
    [field, axes, fixed, showBoundary],
  )
  const active = hover === null ? undefined : byId.get(hover)
  const columns = displayAxis(shape[x], showBoundary)
  const rows = displayAxis(shape[y] ?? 1, showBoundary || shape.length === 1)
  const unit = Math.max(1, Math.min((size.width - 54) / columns.length, (size.height - 50) / rows.length))
  const w = unit * columns.length,
    h = unit * rows.length
  const px = (value: number) => (value - columns.start) * unit
  const py = (value: number) => h - (value - rows.start) * unit
  const left = (size.width - w) / 2 + (shape.length > 1 ? 16 : 0)
  const top = (size.height - h) / 2 - 15
  const glyph = Math.min(1.6, unit / 24)
  const toggle = (id: number | null) => onSelect(id === selected ? null : id)

  return (
    <div className="phase-view" aria-busy={busy}>
      {shape.length > 2 && (
        <fieldset disabled={busy || (field.sliced && !onSlice)} aria-label="Cubical complex slice">
          {field.sliced && !onSlice && <span>Saved slice</span>}
          {axes.map((k, i) => (
            <Selector
              key={i}
              label={i ? 'y' : 'x'}
              title={i ? 'Vertical axis' : 'Horizontal axis'}
              values={names}
              value={k}
              change={(v) => setAxis(i, v)}
            />
          ))}
          {shape.map(
            (n, k) =>
              !axes.includes(k) && (
                <Selector
                  key={k}
                  label={names[k]}
                  title={'Fixed ' + names[k]}
                  values={range(n).map(String)}
                  value={fixed[k]}
                  change={(v) =>
                    change(
                      axes,
                      fixed.map((old, j) => (k === j ? v : old)),
                    )
                  }
                />
              ),
          )}
        </fieldset>
      )}
      <div className="phase-plot" ref={plot}>
        {!cells.length && (
          <p role="status">This slice lies on the boundary. Turn on “Show boundary” to see it.</p>
        )}
        <svg
          width="100%"
          height="100%"
          role="group"
          aria-label={'Cubical complex on ' + axes.map((k) => names[k]).join(' and ')}
        >
          {cells.length > 0 && <g transform={`translate(${left},${top})`}>
            <g className="phase-ticks" textAnchor="middle">
              {columns.ticks.map((i) => (
                <text key={i} x={px(center(i))} y={h + 15}>
                  {i}
                </text>
              ))}
              {shape.length > 1 &&
                rows.ticks.map((i) => (
                  <text key={i} x={-12} y={py(center(i))} dy=".35em">
                    {i}
                  </text>
                ))}
              <text className="phase-axis" x={w / 2} y={h + 32}>
                {names[x]}
              </text>
              {shape.length > 1 && (
                <text className="phase-axis" transform="rotate(-90)" x={-h / 2} y={-26}>
                  {names[y]}
                </text>
              )}
            </g>
            {cells.map(({ id, coords, morse, grade }) => {
              const col = coords[x],
                row = coords[y] ?? 0
              const chosen = morse !== null && morse === selected
              return (
                <rect
                  key={id}
                  className="phase-cell"
                  x={px(boundary(col))}
                  y={py(boundary(row + 1))}
                  width={(1 + (col % 2)) * unit}
                  height={(1 + (row % 2)) * unit}
                  fill={morse === null ? '#fff' : morseColor(morse)}
                  fillOpacity={selected === null || chosen ? 0.7 : 0.16}
                  role={morse === null ? undefined : 'button'}
                  aria-pressed={morse === null ? undefined : chosen}
                  aria-label={
                    `Cell ${id}, grade ${grade}` + (morse === null ? '' : ', Morse set ' + morse)
                  }
                  tabIndex={morse !== null && stops.get(morse) === id ? 0 : undefined}
                  onMouseEnter={() => setHover(id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(id)}
                  onBlur={() => setHover(null)}
                  onClick={() => toggle(morse)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      toggle(morse)
                    } else if (event.key === 'Escape') onSelect(null)
                  }}
                />
              )
            })}
            <g pointerEvents="none" aria-hidden>
              <g stroke="#5b7387" strokeWidth={Math.min(1, unit / 15)}>
                {columns.lines.map((i) => (
                  <path key={i} d={`M${px(boundary(i))} 0v${h}`} />
                ))}
                {rows.lines.map((i) => (
                  <path key={i} d={`M0 ${py(boundary(i))}h${w}`} />
                ))}
              </g>
              {columns.lines.map((i) =>
                rows.lines.map((j) => (
                  <circle
                    key={i + '-' + j}
                    cx={px(boundary(i))}
                    cy={py(boundary(j))}
                    r={Math.min(1.55, unit / 15)}
                    fill="#19334a"
                  />
                )),
              )}
              {showArrows &&
                arrows.map((a, i) => (
                  <g
                    key={i}
                    transform={`translate(${px(a.x)} ${py(a.y)}) rotate(${a.angle}) scale(${glyph})`}
                  >
                    {a.loop ? (
                      <circle r={3.5} fill="#c73636" stroke="white" strokeWidth={1.1} />
                    ) : a.double ? (
                      <path fill="#c73636" d="M-8 0 -2 -3.6V-1H2V-3.6L8 0 2 3.6V1H-2V3.6Z" />
                    ) : (
                      <path fill="#174fbb" d="M-8 -1H2V-3.7L8 0 2 3.7V1H-8Z" />
                    )}
                  </g>
                ))}
              {active && (
                <rect
                  x={px(boundary(active.coords[x]))}
                  y={py(boundary((active.coords[y] ?? 0) + 1))}
                  width={(1 + (active.coords[x] % 2)) * unit}
                  height={(1 + ((active.coords[y] ?? 0) % 2)) * unit}
                  fill="none"
                  stroke="#087c72"
                  strokeWidth={2}
                />
              )}
            </g>
          </g>}
        </svg>
      </div>
      <div className="phase-status">
        {busy ? (
          <span>Loading slice…</span>
        ) : active ? (
          <span>
            Cell {active.id} · ({active.coords.join(', ')}) · Grade {active.grade}
            {active.morse !== null && <b> · M{active.morse}</b>}
          </span>
        ) : selected !== null ? (
          <button type="button" onClick={() => onSelect(null)} aria-label="Clear Morse selection">
            <i style={{ background: morseColor(selected) }} />
            Morse set {selected}
            {!stops.has(selected) && (hidden.has(selected) ? ' hidden at boundary' : ' outside slice')} <X size={13} />
          </button>
        ) : (
          <span>
            {cells.length} cells · {transitions} transitions
          </span>
        )}
        <label>
          <input
            type="checkbox"
            aria-label="Show boundary"
            checked={showBoundary}
            onChange={(e) => {
              setHover(null)
              setShowBoundary(e.target.checked)
            }}
          />
          Show boundary
        </label>
        <label>
          <input
            type="checkbox"
            checked={showArrows}
            onChange={(e) => setShowArrows(e.target.checked)}
          />
          Arrows
        </label>
      </div>
    </div>
  )
}
