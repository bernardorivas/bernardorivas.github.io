import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Field } from './types'
import type { Cut, projection } from './fieldCuts'
import { boundary, center, transitions } from './cubeSceneGeometry'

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

const range = (n: number) => Array.from({ length: n }, (_, k) => k)

// Keep the original coordinate parity when cropping the thin outer layer.
function displayAxis(n: number, showBoundary: boolean) {
  const inset = showBoundary ? 0 : 1
  const ticks = range(n - 2 * inset).map(i => i + inset)
  const start = boundary(inset)
  return { ticks, lines: [...ticks, n - inset], start, length: boundary(n - inset) - start }
}

function plane({ cells, edges }: Cut, axes: number[]) {
  const arrows = transitions(cells, edges, axes).map(({ point, delta, adjacent, from, to, double }) => ({
    x: point[0],
    y: point[1] ?? center(0),
    angle: Math.atan2(-(delta[1] ?? 0), delta[0]) * 180 / Math.PI,
    length: adjacent ? 0 : Math.hypot(...delta),
    double,
    loop: from === to,
  }))
  // Each visible Morse set has one keyboard stop, regardless of its size.
  const stops = new Map<number, number>()
  for (const { id, morse } of cells) {
    if (morse !== null && !stops.has(morse)) stops.set(morse, id)
  }
  return { stops, arrows }
}

type PlaneProps = {
  cut: Cut
  axes: number[]
  shape: number[]
  names: string[]
  selected: number | null
  onSelect: (id: number | null) => void
  showArrows: boolean
  showBoundary: boolean
  active: Field['cells'][number] | null
  onHover: (cell: Field['cells'][number] | null) => void
  projected?: ReturnType<typeof projection>
}

export default function PlanePlot({ cut, axes, shape, names, selected, onSelect, showArrows, showBoundary,
                                    active, onHover, projected }: PlaneProps) {
  const { cells } = cut
  const { stops, arrows } = useMemo(() => plane(cut, axes), [cut, axes])
  const [x, y] = axes
  const plot = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 400, height: 300 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect))
    observer.observe(plot.current!)
    return () => observer.disconnect()
  }, [])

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
    <div className="phase-plot" ref={plot}>
      {!cells.length && (
        <p role="status">{projected ? 'No visible Morse support.' : 'This slice lies on the boundary. Turn on “Show boundary” to see it.'}</p>
      )}
      <svg
        width="100%"
        height="100%"
        role="group"
        aria-label={(projected ? 'Morse support on ' : 'Cubical complex on ') + axes.map((k) => names[k]).join(' and ')}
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
          {cells.map(cell => {
            const { id, coords, morse, grade } = cell
            const part = projected?.parts.get(id)
            const weight = projected?.weights.get(id)
            const col = coords[x],
              row = coords[y] ?? 0
            const width = (1 + (col % 2)) * unit / (part?.count ?? 1)
            const chosen = morse !== null && morse === selected
            return (
              <rect
                key={id}
                className="phase-cell"
                x={px(boundary(col)) + (part?.index ?? 0) * width}
                y={py(boundary(row + 1))}
                width={width}
                height={(1 + (row % 2)) * unit}
                fill={morse === null ? '#fff' : morseColor(morse)}
                fillOpacity={projected && weight ? 0.25 + 0.7 * Math.log1p(weight) / Math.log1p(projected.peak) : selected === null || chosen ? 0.7 : 0.16}
                role={morse === null ? undefined : 'button'}
                aria-pressed={morse === null ? undefined : chosen}
                aria-label={
                  weight ? `M${morse} at (${col}, ${row}), ${weight} support cells` :
                  `Cell ${id}, grade ${grade}` + (morse === null ? '' : ', Morse set ' + morse)
                }
                tabIndex={morse !== null && stops.get(morse) === id ? 0 : undefined}
                onMouseEnter={() => onHover(cell)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(cell)}
                onBlur={() => onHover(null)}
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
                  transform={`translate(${px(a.x)} ${py(a.y)}) rotate(${a.angle}) scale(${a.length ? a.length * unit / 20 : glyph} ${glyph})`}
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
            {active && cells.includes(active) && (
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
  )
}
