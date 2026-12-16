import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Hand, Minus, Plus, RotateCcw } from 'lucide-react'
import type { Field } from './types'
import { arrowPaths, boundary, boxes, center, faces, indices, initial, pick, projection, transitions, xy } from './cubeSceneGeometry'
import type { Camera, Cell, Projection } from './cubeSceneGeometry'
import { webgl } from './cubeSceneGL'
import './CubeScene.css'

type Props = {
  cells: Field['cells']
  edges: Field['edges']
  axes: number[]
  shape: number[]
  names: string[]
  showBoundary: boolean
  showArrows: boolean
  selected: number | null
  onSelect: (id: number | null) => void
  onHover: (cell: Cell | null) => void
  color: (id: number) => string
  weights?: Map<number, number>
}

function Grid({ view, sizes, labels }: { view: Projection; sizes: number[]; labels: string[] }) {
  const { basis, low, high, project, inset, scale } = view
  const far = basis.map((v, i) => v.depth > 0 ? low : high[i])
  return indices.map(i => {
    const v = basis[i], length = Math.hypot(v.x, v.y)
    if (length < 0.13) return null
    const along = (p: number[], n: number) => project(p.map((x, k) => k === i ? n : x))
    const line = (p: number[]) => 'M' + xy(along(p, low)) + 'L' + xy(along(p, high[i]))
    let grid = '', border = ''
    for (const j of indices.filter(j => j !== i)) {
      const at = (n: number) => line(far.map((x, k) => k === j ? n : x))
      for (let n = inset + 1; n < sizes[j] - inset; n++) grid += at(boundary(n))
      border += at(far[j] === low ? high[j] : low)
    }
    const sign = (i === 2 ? v.y : v.x) < 0 ? -1 : 1
    const nx = -v.y * sign / length, ny = v.x * sign / length
    const edge = basis.map((b, k) => b.x * nx + b.y * ny > 0 ? high[k] : low)
    const mid = along(edge, (low + high[i]) / 2)
    const tilt = Math.atan2(v.y * sign, v.x * sign) * 180 / Math.PI
    const step = Math.max(1, Math.ceil(13 / (scale * length * 1.5)))
    return (
      <g key={i} textAnchor="middle" dominantBaseline="central" fontSize={10}>
        <path d={grid} stroke="#dae5ed" strokeWidth={0.7} fill="none" />
        <path d={line(far) + border} stroke="#b3c8d6" strokeWidth={0.9} fill="none" />
        <path d={line(edge)} stroke="#7993a7" fill="none" />
        {Array.from({ length: sizes[i] - 2 * inset }, (_, k) => {
          if (k % step) return null
          const t = along(edge, center(k + inset))
          return <text key={k} x={t.x + 10 * nx} y={t.y + 10 * ny} fill="#607589">{k + inset}</text>
        })}
        <text transform={'translate(' + (mid.x + 27 * nx) + ',' + (mid.y + 27 * ny) + ') rotate(' + (i === 2 ? -90 : tilt) + ')'} fontSize={12} fontWeight={600} fill="#19334a">
          {labels[i]}
        </text>
      </g>
    )
  })
}

function Triad({ view, height, labels }: { view: Projection; height: number; labels: string[] }) {
  return (
    <g transform={'translate(40,' + (height - 38) + ')'}>
      {view.basis.map(({ x, y }, i) => {
        const color = ['#b15147', '#08786d', '#365fa2'][i]
        const angle = Math.atan2(y, x) * 180 / Math.PI
        const length = 22 * Math.hypot(x, y)
        return length < 3 ? null : (
          <g key={i}>
            <path transform={'rotate(' + angle + ')'} d={'M0 0H' + length + 'l-4 -2m4 2l-4 2'}
              fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
            <text textAnchor={x > 0.2 ? 'start' : x < -0.2 ? 'end' : 'middle'} dominantBaseline="central" fill={color} fontWeight={600}
              x={x * 28} y={y * 32} fontSize={10}>{labels[i]}</text>
          </g>
        )
      })}
    </g>
  )
}

function zoom(c: Camera, factor: number, x = 0, y = 0): Camera {
  const zoom = Math.min(20, Math.max(0.25, factor * c.zoom))
  return { ...c, zoom, dx: x + (c.dx - x) * zoom / c.zoom, dy: y + (c.dy - y) * zoom / c.zoom }
}

function move(c: Camera, x: number, y: number, pan: boolean): Camera {
  if (pan) return { ...c, dx: c.dx + x, dy: c.dy + y }
  return { ...c, yaw: c.yaw - x * 0.01, pitch: Math.max(-1.56, Math.min(1.56, c.pitch + y * 0.01)) }
}

export default function CubeScene({
  cells, edges, axes, shape, names, showBoundary, showArrows, selected, onSelect, onHover, color, weights,
}: Props) {
  const scene = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [layer, setLayer] = useState<ReturnType<typeof webgl>>()
  const [camera, setCamera] = useState(initial)
  const [{ width, height }, resize] = useState({ width: 450, height: 350 })
  const [pan, setPan] = useState(false)
  const [active, setActive] = useState<Cell | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; camera: Camera; pan: boolean; moved: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = scene.current!, surface = canvas.current!
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) resize({ width: r.width, height: r.height })
    })
    observer.observe(el)
    function scroll(e: WheelEvent) {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const amount = e.deltaY * (e.deltaMode === 0 ? 1 : 20)
      setCamera(c => zoom(c, Math.exp(-amount * 0.0017),
        e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2 - 6))
    }
    const renderer = webgl(surface)
    setLayer(renderer)
    function lost() { setLayer(null) }
    el.addEventListener('wheel', scroll, { passive: false })
    surface.addEventListener('webglcontextlost', lost)
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', scroll)
      surface.removeEventListener('webglcontextlost', lost)
      renderer?.dispose()
    }
  }, [])
  const sizes = axes.map(k => shape[k]), labels = axes.map(k => names[k])
  const view = useMemo(() => projection(camera, width, height, sizes, showBoundary),
    [camera, width, height, sizes[0], sizes[1], sizes[2], showBoundary])
  const model = useMemo(() => boxes(cells, axes, weights), [cells, axes, weights])
  const sets = useMemo(() => [...new Set(model.map(b => b.cell.morse!))].sort((a, b) => a - b), [model])
  const polygons = useMemo(() => faces(model, view, selected, color), [model, view, selected, color])
  const edges3d = useMemo(() => showArrows ? transitions(cells, edges, axes) : [], [cells, edges, axes, showArrows])
  const layers = useMemo(() => arrowPaths(edges3d, view, selected), [edges3d, view, selected])
  useLayoutEffect(() => layer?.draw(polygons, width, height), [layer, polygons, width, height])

  function hover(cell: Cell | null) {
    if (active === cell) return
    setActive(cell)
    onHover(cell)
  }
  useLayoutEffect(() => { hover(null) }, [cells])
  function hit(e: React.PointerEvent) {
    const rect = scene.current!.getBoundingClientRect()
    return pick(polygons, e.clientX - rect.left, e.clientY - rect.top)
  }
  function toggle(cell: Cell | null) {
    onSelect(!cell || selected === cell.morse ? null : cell.morse)
  }
  function keyboard(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 20 : 13
    switch (e.key) {
      case 'ArrowLeft': setCamera(move(camera, -step, 0, e.shiftKey)); break
      case 'ArrowRight': setCamera(move(camera, step, 0, e.shiftKey)); break
      case 'ArrowUp': setCamera(move(camera, 0, -step, e.shiftKey)); break
      case 'ArrowDown': setCamera(move(camera, 0, step, e.shiftKey)); break
      case '+': case '=': setCamera(zoom(camera, 1.25)); break
      case '-': setCamera(zoom(camera, 0.8)); break
      case '0': setCamera(initial); break
      case '[': case ']': {
        const sets = [...new Map(model.map(b => [b.cell.morse, b.cell])).values()]
        const i = sets.findIndex(cell => cell.morse === active?.morse)
        const next = i < 0 ? 0 : (i + sets.length + (e.key === ']' ? 1 : -1)) % sets.length
        hover(sets[next] ?? null)
        break
      }
      case 'Enter': case ' ': if (active) toggle(active); break
      case 'Escape': hover(null); onSelect(null); break
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  const points = (v: typeof polygons[number]) => v.corners.map(xy).join(' ')
  const stroke = Math.min(2.15, Math.max(0.62, view.scale * 0.06))
  return (
    <div className="cube-scene">
      <div className="cube-viewport" ref={scene} tabIndex={0} role="group"
        aria-label={(weights ? '3D Morse support on ' : '3D cubical complex on ') + labels.join(', ')}
        aria-description="Drag or use arrow keys to rotate. Hold Shift to pan. Scroll or use plus and minus to zoom. Press 0 to reset, brackets to browse Morse sets, Enter to select or Escape to clear."
        style={{ cursor: pan ? 'grab' : active ? 'pointer' : 'move' }}
        onKeyDown={keyboard} onBlur={() => hover(null)}
        onContextMenu={e => e.preventDefault()}
        onPointerDown={e => {
          if (drag.current) return
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture?.(e.pointerId)
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, camera, pan: pan || e.shiftKey || e.button !== 0, moved: false }
        }}
        onPointerMove={e => {
          const start = drag.current
          if (!start) return hover(hit(e))
          if (start.id !== e.pointerId) return
          const x = e.clientX - start.x, y = e.clientY - start.y
          if (!start.moved && Math.hypot(x, y) < 3) return
          start.moved = true
          hover(null)
          setCamera(move(start.camera, x, y, start.pan))
        }}
        onPointerUp={e => {
          const start = drag.current
          if (!start || start.id !== e.pointerId) return
          drag.current = null
          if (!start.moved && e.button === 0) toggle(hit(e))
        }}
        onLostPointerCapture={() => { drag.current = null }}
        onPointerLeave={() => hover(null)}>
        <svg aria-hidden="true"><Grid view={view} labels={labels} sizes={sizes} /></svg>
        <canvas ref={canvas} hidden={!layer} aria-hidden="true" />
        <svg aria-hidden="true">
          {layer === null && polygons.map((p, i) => <polygon key={i} points={points(p)}
            fill={'rgb(' + p.rgb.join(',') + ')'} fillOpacity={p.opacity} />)}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {layers.map((paths, i) => (
              <g key={i} opacity={selected !== null ? 1 : [0.4, 0.78, 1][i]}>
                {(['single', 'double', 'loop'] as const).map(kind => paths[kind] && (
                  <g key={kind} className={'cube-' + kind}>
                    <path stroke="#fff" opacity={0.64} strokeWidth={stroke * 1.95} d={paths[kind]} />
                    <path stroke={kind === 'single' ? '#174fbb' : '#c23038'} strokeWidth={stroke} d={paths[kind]} />
                  </g>
                ))}
              </g>
            ))}
            {active && polygons.filter(p => p.cell.id === active.id).map((p, i) =>
              <polygon key={i} points={points(p)} stroke="#14364a" strokeWidth={1.9} />)}
          </g>
          <Triad view={view} height={height} labels={labels} />
        </svg>
      </div>
      <div className="cube-tools">
        <button type="button" className="icon" aria-label="Pan" title="Pan instead of rotating (Shift + drag)"
          aria-pressed={pan} onClick={() => setPan(!pan)}><Hand size={15} /></button>
        <button type="button" className="icon" aria-label="Zoom out" title="Zoom out (−)"
          onClick={() => setCamera(zoom(camera, 0.8))}><Minus size={16} /></button>
        <button type="button" className="icon" aria-label="Zoom in" title="Zoom in (+)"
          onClick={() => setCamera(zoom(camera, 1.25))}><Plus size={16} /></button>
        <button type="button" className="icon" aria-label="Reset 3D view" title="Reset 3D view (0)"
          onClick={() => { setCamera(initial); setPan(false) }}><RotateCcw size={15} /></button>
      </div>
      <span className="cube-help">Drag to rotate · Shift to pan</span>
      {sets.length > 0 && (
        <div className="cube-focus" role="group" aria-label="Morse sets in view">
          {sets.map(id => (
            <button type="button" key={id} aria-pressed={id === selected} title={'Isolate Morse set ' + id}
              onClick={() => onSelect(id === selected ? null : id)}>
              <i style={{ background: color(id) }} />M{id}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
