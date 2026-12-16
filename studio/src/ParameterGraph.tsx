import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { Maximize, Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import type { SummaryNode } from './types'
import { createGraphLayer } from './ParameterGraphGL'
import './ParameterGraph.css'

type Props = {
  nodes: SummaryNode[]
  selected: number
  onSelect: (id: number) => void
  mode: 'local' | 'all' | 'regions'
}

type Coloring = 'none' | 'essential' | 'minimal' | 'type' | 'coverage'
const coverageColors = {
  Compatible: '#087669', Excluded: '#ad4558', Unresolved: '#936013', Untested: '#a5b4c3', 'Mixed region': '#725597',
}
const palette = ['#087669', '#3464a0', '#83489b', '#ae4c66', '#935a12', '#13788d', '#597434', '#65549c',
  '#a43e31', '#534873', '#365672', '#76692c', '#853468']

function categoryColor(value: number) {
  if (value < palette.length) return palette[value]
  // Space additional categories around the hue circle. WebGL and Canvas use the same RGB bytes.
  const hue = (value * 0.61803398875 % 1) * 2 * Math.PI
  return '#' + [0, 2, 4].map(k => Math.round(99 + 60 * Math.cos(hue + k * Math.PI / 3)).toString(16)).join('')
}

function parameterColor(node: SummaryNode, colorBy: Coloring) {
  if (colorBy === 'coverage') return coverageColors[node.coverage ?? 'Untested']
  if (colorBy === 'none') return '#254866'
  if (colorBy === 'essential') {
    return node.essential === undefined ? '#776195' : node.essential ? '#087669' : '#526c88'
  }
  const value = colorBy === 'type' ? node.kind : node.sinks
  return value === undefined ? '#a5b4c3' : categoryColor(value)
}

function ColorKey({ nodes, vertices, color, change, active }: {
  nodes: SummaryNode[]
  vertices: Vertex[]
  color: Coloring
  change: (color: Coloring) => void
  active: number
}) {
  const available = useMemo(() => ({
    coverage: nodes.some(n => n.coverage !== undefined),
    essential: nodes.every(n => n.essential !== undefined),
    minimal: nodes.every(n => n.sinks !== undefined),
    type: nodes.every(n => n.kind !== undefined),
  }), [nodes])
  const labels = useMemo(() => {
    if (color === 'none') return []
    const keys = new Map<string, string>()
    for (const { node } of vertices) {
      const label = color === 'coverage' ? node.coverage ?? 'Untested' : color === 'essential'
        ? node.essential === undefined ? 'Mixed region' : node.essential ? 'Essential' : 'Nonessential'
        : String(color === 'minimal' ? node.sinks : node.kind)
      keys.set(label, parameterColor(node, color))
    }
    return [...keys].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
  }, [vertices, color])
  if (!Object.values(available).some(Boolean)) return null
  const current = vertices[active]?.node
  return (
    <div className="color-key">
      <select className="compact" aria-label="Graph coloring" value={color} onChange={e => change(e.target.value as Coloring)}>
        <option value="none">Uniform</option>
        {available.coverage && <option value="coverage">Sample coverage</option>}
        {available.essential && <option value="essential">Essentiality</option>}
        {available.minimal && <option value="minimal">Minimal nodes</option>}
        {available.type && <option value="type">Conley–Morse graph type</option>}
      </select>
      {labels.length > 14 && color === 'type' && current ? (
        <span><i style={{ background: parameterColor(current, color) }} />Type {current.kind} · {labels.length} types in view</span>
      ) : labels.map(([label, background]) => <span key={label}><i style={{ background }} />{label}</span>)}
    </div>
  )
}

type Point = { x: number; y: number }
type Vertex = Point & {
  node: SummaryNode
  count: number
  near: Set<number>
  label: string
}

function bounds(points: Point[]) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { x, y } of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { left, top, w: right - left, h: bottom - top }
}

// Project a few graph-distance coordinates onto two principal axes. The
// number of landmarks is bounded, so this needs no all-pairs distance table.
function project(points: Vertex[], neighbors: number[][]) {
  const n = points.length
  const nearest = new Float64Array(n).fill(Infinity)
  const distances: Float64Array[] = []
  let pivot = 0
  for (let k = 0; k < Math.min(12, n); k++) {
    const row = new Float64Array(n).fill(-1)
    const queue = [pivot]
    row[pivot] = 0
    for (let head = 0; head < n; head++) {
      const a = queue[head]
      for (const b of neighbors[a])
        if (row[b] < 0) {
          row[b] = row[a] + 1
          queue.push(b)
        }
    }
    const mean = row.reduce((sum, value) => sum + value) / n
    pivot = 0
    for (let i = 0; i < n; i++) {
      nearest[i] = Math.min(nearest[i], row[i])
      if (nearest[i] > nearest[pivot]) pivot = i
      row[i] -= mean
    }
    distances.push(row)
  }
  const dot = (a: Float64Array, b: Float64Array) => {
    let value = 0
    for (let i = 0; i < n; i++) value += a[i] * b[i]
    return value
  }
  function axis(initial: number, previous?: Float64Array) {
    let v = distances[initial].slice()
    const iterations = n > 10000 ? 6 : 14
    for (let k = 0; k < iterations; k++) {
      const next = new Float64Array(n)
      for (const row of distances) {
        const weight = dot(row, v)
        for (let i = 0; i < n; i++) next[i] += row[i] * weight
      }
      if (previous) {
        const a = dot(previous, next)
        for (let i = 0; i < n; i++) next[i] -= a * previous[i]
      }
      const norm = Math.sqrt(dot(next, next))
      if (norm < 1e-8) return new Float64Array(n)
      for (let i = 0; i < n; i++) next[i] /= norm
      v = next
    }
    return v
  }
  const x = axis(0),
    y = axis(2, x)
  for (let i = 0; i < n; i++) {
    points[i].x = x[i] * n * 0.35
    points[i].y = y[i] * n * 0.35
  }

  // Resolve coincident projections locally. Cap per-bin work even for
  // thousands of vertices with the same distance vector.
  for (let pass = 0; pass < (n > 10000 ? 3 : 12); pass++) {
    const bins = new Map<number, Point[]>()
    for (let i = 0; i < n; i++) {
      const p = points[i]
      const key = Math.floor(p.x) + Math.floor(p.y) * (4 * n)
      for (const offset of [-4 * n, 0, 4 * n])
        for (let k = -1; k <= 1; k++) {
          const bin = bins.get(key + offset + k)
          if (!bin) continue
          for (const other of bin) {
            let dx = p.x - other.x,
              dy = p.y - other.y
            let length = Math.sqrt(dx * dx + dy * dy)
            if (length >= 1) continue
            if (length < 1e-6) {
              dx = Math.cos(i * 2.4) * 0.01
              dy = Math.sin(i * 2.4) * 0.01
              length = 0.01
            }
            const push = (1 - length) / (2 * length)
            p.x += dx * push
            p.y += dy * push
            other.x -= dx * push
            other.y -= dy * push
          }
        }
      const bin = bins.get(key)
      if (!bin) bins.set(key, [p])
      else if (bin.length < 8) bin.push(p)
    }
  }
}

function ring(points: Vertex[]) {
  const n = points.length
  const radius = Math.max(1, n / 6)
  points.forEach((p, i) => {
    const angle = (2 * Math.PI * i) / n - (n % 2 === 0 && n !== 2 ? Math.PI / n : Math.PI / 2)
    p.x = (n === 2 ? (i === 0 ? -1 : 1) : Math.cos(angle)) * radius
    p.y = n === 2 ? 0 : Math.sin(angle) * radius
  })
}

function arrange(vertices: Vertex[], local: boolean) {
  if (local && vertices.length > 2) {
    ring(vertices.slice(1))
    return
  }
  const seen = new Set<number>()
  const groups = []
  for (let i = 0; i < vertices.length; i++) {
    if (seen.has(i)) continue
    const ids = [i]
    seen.add(i)
    for (const a of ids)
      for (const b of vertices[a].near) {
        if (!seen.has(b)) {
          ids.push(b)
          seen.add(b)
        }
      }
    const points = ids.map((index) => vertices[index])
    const hub = points.find((p) => p.near.size === points.length - 1)
    if (points.length === 2) {
      ring(points)
    } else if (points.length > 2) {
      if (hub && points.every((p) => p === hub || p.near.size === 1)) {
        ring(points.filter((p) => p !== hub))
      } else {
        const ix = new Map(ids.map((id, j) => [id, j]))
        project(
          points,
          points.map((p) => Array.from(p.near, (k) => ix.get(k)!)),
        )
      }
    }
    groups.push({ points, ...bounds(points) })
  }
  // Pack disconnected components independently. Never draw virtual links.
  if (groups.length <= 1) return
  groups.sort((a, b) => b.h - a.h)
  const width = Math.sqrt(1.3 * groups.reduce((s, g) => s + (g.w + 2) * (g.h + 2), 0))
  let x = 0,
    y = 0,
    height = 0
  for (const g of groups) {
    if (x && x + g.w > width) {
      x = 0
      y += height + 2
      height = 0
    }
    for (const p of g.points) {
      p.x += x - g.left
      p.y += y - g.top
    }
    x += g.w + 2
    height = Math.max(height, g.h)
  }
}

function graph(nodes: SummaryNode[], mode: Props['mode'], center?: number) {
  const focal = center == null ? undefined : nodes.find((n) => n.id === center)
  const local = focal && new Set([focal.id, ...focal.neighbors])
  const input = (
    local ? nodes.filter((n) => local.has(n.id) || n.neighbors.includes(center!)) : nodes.slice()
  ).sort((a, b) => Number(b.id === center) - Number(a.id === center) || a.id - b.id)
  const adj = new Map(input.map((n) => [n.id, new Set<number>()]))
  for (const node of input)
    for (const id of node.neighbors) {
      if (id === node.id || !adj.has(id)) continue
      adj.get(node.id)!.add(id)
      adj.get(id)!.add(node.id)
    }
  const byId = new Map(input.map((n) => [n.id, n]))
  const index = new Map<number, number>()
  const vertices: Vertex[] = []
  for (const node of input) {
    if (index.has(node.id)) continue
    const region = mode === 'regions' && node.region != null
    const members = [node.id]
    index.set(node.id, vertices.length)
    if (region)
      for (const a of members)
        for (const b of adj.get(a)!) {
          if (!index.has(b) && byId.get(b)!.region === node.region) {
            index.set(b, vertices.length)
            members.push(b)
          }
        }
    // A region can contain both essential and nonessential parameters.
    const mixed = members.some(id => byId.get(id)!.essential !== node.essential)
    const mixedCoverage = members.some(id => byId.get(id)!.coverage !== node.coverage)
    vertices.push({
      node: {
        ...node, essential: mixed ? undefined : node.essential,
        coverage: mixedCoverage ? 'Mixed region' : node.coverage,
      },
      count: members.length,
      x: 0,
      y: 0,
      near: new Set(),
      label: region ? 'R' + node.region : String(node.id),
    })
  }
  for (const [a, links] of adj)
    for (const b of links) {
      const i = index.get(a)!,
        j = index.get(b)!
      if (i !== j) vertices[i].near.add(j)
    }
  arrange(vertices, !!focal)
  return { vertices, index, box: bounds(vertices) }
}

const origin = { x: 0, y: 0, zoom: 1 }
type ScreenVertex = Vertex & { radius: number; stretch: number; color: string }

function draw(
  canvas: HTMLCanvasElement,
  points: ScreenVertex[],
  active: number,
  hover: number,
  accelerated: boolean,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  const dpr = window.devicePixelRatio || 1
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = 'round'
  const links = (highlight: number) => {
    ctx.beginPath()
    const end = highlight < 0 ? points.length : highlight + 1
    for (let i = Math.max(highlight, 0); i < end; i++) {
      const p = points[i]
      for (const j of p.near) {
        if (highlight === -1 && j <= i) continue
        const q = points[j]
        if (
          Math.max(p.x, q.x) < 0 ||
          Math.min(p.x, q.x) > w ||
          Math.max(p.y, q.y) < 0 ||
          Math.min(p.y, q.y) > h
        )
          continue
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(q.x, q.y)
      }
    }
    ctx.stroke()
  }
  const dense = points.length > 120
  ctx.strokeStyle = dense ? '#486c8c35' : '#bbcad6'
  ctx.lineWidth = dense ? 0.75 : 1.3
  if (!accelerated) links(-1)
  ctx.lineWidth = dense ? 1.6 : 2
  ctx.strokeStyle = '#447c8d'
  if (active >= 0) links(active)
  ctx.strokeStyle = '#df8336'
  if (hover >= 0 && hover !== active) links(hover)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const dot = (p: ScreenVertex, radius: number, color: string) => {
    ctx.beginPath()
    if (p.stretch) {
      const half = radius + p.stretch
      ctx.roundRect(p.x - half, p.y - radius, half * 2, radius * 2, radius)
    } else ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()
  }
  const paint = (i: number, emphasized: boolean, labelsOnly = false) => {
    const p = points[i],
      r = p.radius
    if (p.x < -50 || p.x > w + 50 || p.y < -50 || p.y > h + 50) return
    if (i === active || i === hover) {
      dot(p, r + 7, '#fb923c33')
      dot(p, r + 4, i === active ? '#eb8835' : '#ffb773')
      dot(p, r + 2, '#fff')
    } else if (!labelsOnly && r > 3) dot(p, r + 1.3, '#fff')
    if (!labelsOnly) dot(p, r, p.color)
    const width = p.label.length * 7
    const inside = p.stretch > 0 || r >= Math.max(9, p.label.length * 2.8 + 1)
    if (!inside && !emphasized && (r < 8 || r * 3 < width)) return
    const fontSize = inside && r < 12 ? 10 : r >= 16 || emphasized ? 12 : 11
    ctx.font = '600 ' + fontSize + 'px "Inter Variable", system-ui, sans-serif'
    const y = p.y + (inside ? 0.5 : r + 13)
    if (!inside) {
      ctx.lineWidth = 4
      ctx.strokeStyle = '#fff'
      ctx.strokeText(p.label, p.x, y)
    }
    ctx.fillStyle = inside && p.color !== '#a5b4c3' ? '#fff' : '#183451'
    ctx.fillText(p.label, p.x, y, inside ? 2 * (r + p.stretch) - 3 : 120)
  }
  const emphasis = new Set<number>()
  if (active >= 0) for (const j of points[active].near) emphasis.add(j)
  if (hover >= 0) for (const j of points[hover].near) emphasis.add(j)
  emphasis.delete(active)
  emphasis.delete(hover)
  // The WebGL layer has all ordinary markers. Their labels become visible
  // together at radius 8, above the minimum radius of any focus marker.
  if (!accelerated || points[0]?.radius >= 8) {
    for (let i = 0; i < points.length; i++) {
      if (i !== active && i !== hover && !emphasis.has(i)) paint(i, false, accelerated)
    }
  }
  for (const i of emphasis) paint(i, points[i].radius >= 9)
  if (active >= 0) paint(active, true)
  if (hover >= 0 && hover !== active) paint(hover, true)
}

export default function ParameterGraph({ nodes, selected, onSelect, mode }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const background = useRef<HTMLCanvasElement>(null)
  const layer = useRef<ReturnType<typeof createGraphLayer>>(null)
  const [fallback, setFallback] = useState(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [chosenColor, setColor] = useState<Coloring>()
  const colorBy = chosenColor ?? (nodes[0]?.coverage ? 'coverage' : 'none')
  useLayoutEffect(() => { setColor(undefined) }, [nodes])
  const [angle, setAngle] = useState(0)
  const [camera, move] = useState(origin)
  const [hover, setHover] = useState(-1)
  const drag = useRef<{ start: Point; camera: typeof origin; moved: boolean } | null>(null)
  const center = mode === 'local' ? selected : undefined
  const base = useMemo(() => graph(nodes, mode, center), [nodes, mode, center])
  // Rotate the layout once for both renderers, hit testing and keyboard navigation. Text stays upright.
  const layout = useMemo(() => {
    if (!angle) return base
    const rad = angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad)
    const vertices = base.vertices.map(v => ({ ...v, x: c * v.x - s * v.y, y: s * v.x + c * v.y }))
    return { vertices, index: base.index, box: bounds(vertices) }
  }, [base, angle])
  function turn(delta: number) {
    setHover(-1)
    setAngle(a => (a + delta + 360) % 360)
  }
  function fit() {
    setAngle(0)
    move(origin)
    setHover(-1)
  }
  const active = layout.index.get(selected) ?? -1
  // A 16-bit index buffer fits the study limit without WebGL extensions.
  const accelerated =
    !fallback && mode !== 'local' && layout.vertices.length >= 500 && layout.vertices.length <= 65536
  const { w, h } = size
  const view = useMemo(() => {
    const { vertices, box } = layout
    const availableX = Math.max(50, w - 106) / Math.max(box.w, 1)
    const availableY = Math.max(50, h - 88) / Math.max(box.h, 1)
    const scale = Math.min(availableX, availableY) * camera.zoom
    // High-dimensional parameter IDs often have six or more digits.
    // Widen local labels without increasing their vertical footprint.
    const longIds = mode === 'local' && vertices.some((v) => v.label.length > 4)
    const radius = longIds
      ? Math.max(2, Math.min(15, scale * 0.22))
      : Math.max(1.4, Math.min(19, scale * (vertices.length < 100 ? 0.35 : 0.25)))
    const sx = longIds ? Math.min(availableX * camera.zoom, scale * 1.2) : scale
    const tx = w / 2 + camera.x - (box.left + box.w / 2) * sx
    const ty = h / 2 + camera.y - (box.top + box.h / 2) * scale
    return { w, h, radius, longIds, sx, sy: scale, tx, ty }
  }, [layout, mode, camera, w, h])
  const points = useMemo(() => {
    const { vertices } = layout
    const { radius, longIds, sx, sy, tx, ty } = view
    const focus = vertices[active]
    return vertices.map((v, i) => ({
      ...v,
      x: v.x * sx + tx,
      y: v.y * sy + ty,
      radius: Math.max(i === active ? 6 : focus?.near.has(i) ? 4 : 0, radius),
      stretch:
        longIds && radius >= 8 ? Math.max(0, v.label.length * (radius < 12 ? 3 : 3.8) + 3 - radius) : 0,
      color: parameterColor(v.node, colorBy),
    }))
  }, [layout, active, colorBy, view])
  useLayoutEffect(() => {
    const el = canvas.current!
    const resize = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    setHover(-1)
    move(origin)
  }, [base])
  // A selection from another panel can be outside the user's zoomed view.
  // Reveal it once, then let the user pan freely.
  const previous = useRef(selected)
  useLayoutEffect(() => {
    if (previous.current === selected) return
    previous.current = selected
    setHover(-1)
    const p = points[active]
    if (p && mode !== 'local' && (p.x < 24 || p.x > w - 24 || p.y < 24 || p.y > h - 24))
      move((c) => ({ ...c, x: c.x + w / 2 - p.x, y: c.y + h / 2 - p.y }))
  }, [selected, mode, points, active, w, h])
  useLayoutEffect(() => {
    if (!accelerated) return
    const el = background.current!
    const disable = () => setFallback(true)
    el.addEventListener('webglcontextlost', disable)
    try {
      layer.current = createGraphLayer(el, layout.vertices, (v) => parameterColor(v.node, colorBy))
      if (!layer.current) disable()
    } catch {
      disable()
    }
    return () => {
      el.removeEventListener('webglcontextlost', disable)
      layer.current?.dispose()
      layer.current = null
    }
  }, [accelerated, layout, colorBy])
  useLayoutEffect(() => {
    if (!view.w || !view.h || !accelerated) return
    try {
      if (!layer.current?.draw(view)) setFallback(true)
    } catch {
      setFallback(true)
    }
  }, [view, accelerated, colorBy])
  useLayoutEffect(() => {
    if (w && h) draw(canvas.current!, points, active, hover < points.length ? hover : -1, accelerated)
  }, [points, active, hover, w, h, accelerated])

  function zoom(factor: number, x = 0, y = 0) {
    setHover(-1)
    move((c) => {
      const zoom = Math.min(64, Math.max(0.3, c.zoom * factor))
      return { zoom, x: x + ((c.x - x) * zoom) / c.zoom, y: y + ((c.y - y) * zoom) / c.zoom }
    })
  }
  useLayoutEffect(() => {
    const el = canvas.current!
    function wheel(event: WheelEvent) {
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
      zoom(
        Math.exp(-delta * 0.0016),
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2,
      )
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  function hit(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top
    let best = Infinity,
      index = -1
    points.forEach((p, i) => {
      const d = Math.max(0, Math.abs(p.x - x) - p.stretch) ** 2 + (p.y - y) ** 2
      if (d <= Math.max(8, p.radius + 2) ** 2 && d < best) {
        best = d
        index = i
      }
    })
    return index
  }
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const grab = drag.current
    if (!grab) {
      setHover(hit(event))
      return
    }
    const dx = event.clientX - grab.start.x,
      dy = event.clientY - grab.start.y
    if (!grab.moved && dx * dx + dy * dy < 16) return
    grab.moved = true
    setHover(-1)
    move({ ...grab.camera, x: grab.camera.x + dx, y: grab.camera.y + dy })
  }
  function keydown(event: KeyboardEvent<HTMLCanvasElement>) {
    const directions: Record<string, number[]> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowDown: [0, 1],
      ArrowUp: [0, -1],
    }
    const i = hover >= 0 ? hover : Math.max(active, 0)
    const start = points[i]
    if (!start) return
    if (directions[event.key]) {
      const [dx, dy] = directions[event.key]
      let best = Infinity,
        index = i
      points.forEach((p, j) => {
        const x = p.x - start.x,
          y = p.y - start.y
        const forward = x * dx + y * dy
        if (forward < 1) return
        const score = ((x * x + y * y) / forward) * (start.near.has(j) ? 1 : 3)
        if (score < best) {
          best = score
          index = j
        }
      })
      const p = points[index]
      if (p.x < 24 || p.x > w - 24 || p.y < 24 || p.y > h - 24)
        move((c) => ({ ...c, x: c.x + w / 2 - p.x, y: c.y + h / 2 - p.y }))
      setHover(index)
    } else if (event.key === 'Enter' || event.key === ' ') onSelect(start.node.id)
    else if (event.key === '+' || event.key === '=') zoom(1.4)
    else if (event.key === '-') zoom(1 / 1.4)
    else if (event.key === '[') turn(-15)
    else if (event.key === ']') turn(15)
    else if (event.key === '0' || event.key === 'Home') fit()
    else if (event.key === 'Escape') setHover(-1)
    else return
    event.preventDefault()
  }
  const tip = points[hover]
  const region = mode === 'regions' && tip?.node.region != null
  return (
    <div className="pg-view">
      <div className="parameter-graph">
        {accelerated && <canvas className="pg-base" aria-hidden="true" ref={background} />}
        <canvas
          ref={canvas}
          tabIndex={0}
          role="application"
          aria-label={
            'Parameter graph. ' +
            points.length +
            (mode === 'regions' ? ' regions' : ' parameters') +
            '. Selected parameter ' +
            selected +
            '. Rotation ' + angle + ' degrees. Arrow keys to explore, Enter to select, brackets to rotate, plus and minus to zoom, 0 to fit.'
          }
          onKeyDown={keydown}
          onBlur={() => setHover(-1)}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { start: { x: e.clientX, y: e.clientY }, camera, moved: false }
          }}
          onPointerMove={(e) => {
            if (e.isPrimary) pointerMove(e)
          }}
          onPointerUp={(e) => {
            if (!e.isPrimary || !drag.current) return
            const index = hit(e)
            if (!drag.current.moved && index >= 0) onSelect(points[index].node.id)
            drag.current = null
            setHover(-1)
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerLeave={() => setHover(-1)}
          style={{ cursor: tip ? 'pointer' : 'grab' }}
        />
        {!points.length && <div className="pg-empty">No computed parameters</div>}
        <div className="pg-tools">
          <button
            type="button"
            title="Zoom in (+)"
            aria-label="Zoom in on parameter graph"
            disabled={camera.zoom >= 64}
            onClick={() => zoom(1.4)}
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            title="Zoom out (−)"
            aria-label="Zoom out on parameter graph"
            disabled={camera.zoom <= 0.3}
            onClick={() => zoom(1 / 1.4)}
          >
            <Minus size={15} />
          </button>
          <button type="button" title="Rotate left 15° ([)" aria-label="Rotate graph left" onClick={() => turn(-15)}>
            <RotateCcw size={15} />
          </button>
          <button type="button" title="Rotate right 15° (])" aria-label="Rotate graph right" onClick={() => turn(15)}>
            <RotateCw size={15} />
          </button>
          <button
            type="button"
            title="Fit and reset graph (0)"
            aria-label="Fit parameter graph"
            onClick={fit}
          >
            <Maximize size={14} />
          </button>
        </div>
        {tip && (
          <div
            className="pg-tip"
            role="status"
            style={{
              left: Math.max(5, Math.min(w - 185, tip.x - 90)),
              top: tip.y > 90 ? tip.y - tip.radius - 70 : tip.y + tip.radius + 10,
            }}
          >
            <strong>{region ? 'Region ' + tip.node.region : 'Parameter ' + tip.node.id}</strong>
            <span>
              {[
                region ? tip.count + (tip.count === 1 ? ' parameter' : ' parameters') : null,
                tip.node.coverage ?? null,
                tip.node.sinks != null
                  ? tip.node.sinks + (tip.node.sinks === 1 ? ' minimal node' : ' minimal nodes')
                  : null,
                tip.node.essential !== undefined ? (tip.node.essential ? 'Essential' : 'Nonessential') :
                  region && colorBy === 'essential' ? 'Mixed essentiality' : null,
                !region && tip.node.kind != null ? 'Type ' + tip.node.kind : null,
                !region && tip.node.region != null ? 'Region ' + tip.node.region : null,
              ]
                .filter(Boolean)
                .join(' · ') || tip.near.size + ' neighbors in view'}
            </span>
          </div>
        )}
      </div>
      <ColorKey nodes={nodes} vertices={layout.vertices} color={colorBy} change={setColor} active={active} />
    </div>
  )
}
