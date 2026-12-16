import { useRef, useState, useEffect } from 'react'
import type { PointerEvent } from 'react'
import {
  ArrowUpRight,
  Check,
  CirclePlus,
  Maximize,
  Minus,
  MousePointer2,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  Redo2,
  X,
} from 'lucide-react'
import { changeEdge, connections, layout, parse, serialize } from './network'
import type { Design, Point, Variable } from './network'

const nodeStroke = '#3c566d'
const nodeFill = '#fdfefe'
const strokes = ['#0b895f', '#d56520']
type Tool = 'move' | 'node' | 'activate' | 'repress'
type Selection = { name: string } | { from: string; to: string; negative: boolean }
type Props = { design: Design; onChange: (design: Design) => void; undo?: () => void; redo?: () => void }
const toolbar: [Tool, string, React.ReactNode][] = [
  ['move', 'Select and drag', <MousePointer2 size={18} />],
  ['node', 'Add node', <CirclePlus size={19} />],
  ['activate', 'Add activation', <ArrowUpRight size={21} />],
  [
    'repress',
    'Add repression',
    <svg width="20" height="20" viewBox="0 0 20 20">
      <path d="M3 17 14 6m-4-4 8 8" stroke="currentColor" strokeWidth="1.8" fill="none" />
    </svg>,
  ],
]
function route(a: Point, b: Point, r: number, reverse: boolean, loop: boolean) {
  if (loop) {
    const d = r * 0.65,
      h = r * 0.76
    return `M ${a.x - d} ${a.y - h} C ${a.x - r * 2} ${a.y - r * 3.1} ${a.x + r * 2} ${a.y - r * 3.1} ${a.x + d} ${a.y - h}`
  }
  const dx = b.x - a.x,
    dy = b.y - a.y,
    theta = Math.atan2(dy, dx),
    offset = reverse ? 0.28 : 0
  const x = a.x + Math.cos(theta - offset) * r,
    y = a.y + Math.sin(theta - offset) * r
  const ex = b.x - Math.cos(theta + offset) * r,
    ey = b.y - Math.sin(theta + offset) * r
  const gap = reverse ? Math.min(68, 0.17 * Math.hypot(dx, dy)) : 0
  const cx = (a.x + b.x) / 2 + Math.sin(theta) * gap,
    cy = (a.y + b.y) / 2 - Math.cos(theta) * gap
  return `M ${x} ${y} Q ${cx} ${cy} ${ex} ${ey}`
}
function Markers({ prefix }: { prefix: string }) {
  return (
    <defs>
      <marker id={prefix + 'a'} markerWidth="8" markerHeight="8" refX="7.5" refY="4" orient="auto">
        <path d="M0 0 8 4 0 8 1.5 4Z" fill={strokes[0]} />
      </marker>
      <marker id={prefix + 'r'} markerWidth="8" markerHeight="10" refX="3" refY="5" orient="auto">
        <path d="M2 1V9" stroke={strokes[1]} strokeWidth="1.65" strokeLinecap="round" />
      </marker>
    </defs>
  )
}
export function MiniNetwork({ spec }: { spec: string }) {
  const nodes = parse(spec),
    pos = layout(nodes, {}),
    arcs = connections(nodes)
  return (
    <svg width="38" height="34" viewBox="0 0 620 500" aria-hidden>
      {arcs.map(({ from, to, negative }, k) => (
        <path
          key={k}
          d={
            route(
              pos[from],
              pos[to],
              60,
              arcs.some((e) => e.from === to && e.to === from),
              from === to,
            )
          }
          fill="none"
          stroke={strokes[+negative]}
          strokeWidth="19"
        />
      ))}
      {nodes.map(n => (
        <circle
          key={n.name}
          cx={pos[n.name].x}
          cy={pos[n.name].y}
          r={nodes.length > 4 ? 42 : 62}
          fill={nodeFill}
          stroke={nodeStroke}
          strokeWidth="21"
        />
      ))}
    </svg>
  )
}
export function Canvas({ design, onChange, undo, redo }: Props) {
  const nodes = parse(design.spec),
    edges = connections(nodes),
    svg = useRef<SVGSVGElement>(null)
  const [tool, setTool] = useState<Tool>('move'),
    [source, setSource] = useState('')
  const [sel, select] = useState<Selection | null>(null),
    [edit, setEdit] = useState('')
  const [preview, setPreview] = useState<Record<string, Point>>({})
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 })
  const drag = useRef<{ start: Point; at: Point; name: string; delta?: Point } | null>(null)
  const pos = { ...layout(nodes, design.positions), ...preview }
  const r = nodes.length <= 2 ? 55 : nodes.length <= 4 ? 43 : 34
  const wire = tool === 'activate' || tool === 'repress'
  function clear() {
    select(null)
    setSource('')
    setTool('move')
  }
  useEffect(() => {
    clear()
    setPreview({})
  }, [design.spec])
  function change(ns: Variable[], positions = pos) {
    onChange({ ...design, spec: serialize(ns), positions })
    clear()
  }
  function insert(where: Point) {
    const name = [
      'X',
      'Y',
      'Z',
      'W',
      ...Array.from({ length: nodes.length + 1 }, (_, i) => 'N' + (i + 1)),
    ].find((x) => !nodes.some((n) => n.name === x))!
    change([...nodes, { name, essential: false, boolean: false, factors: [] }], { ...pos, [name]: where })
  }
  function choose(name: string) {
    if (wire) {
      if (!source) setSource(name)
      else change(changeEdge(nodes, source, name, tool === 'repress'))
    } else {
      select({ name })
      setEdit(name)
      setTool('move')
    }
  }
  function point(e: PointerEvent) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return { x: p.x, y: p.y }
  }
  function begin(e: PointerEvent<SVGSVGElement>, name = '') {
    if (e.button !== 0) return
    const p = point(e)
    if (name && wire) {
      choose(name)
      return
    }
    if (!name && tool === 'node') {
      insert(p)
      return
    }
    if (!name) {
      select(null)
      setSource('')
    }
    const at = name ? pos[name] : pan
    drag.current = { name, start: p, at }
    svg.current!.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    const p = point(e),
      dx = p.x - d.start.x,
      dy = p.y - d.start.y
    if (Math.hypot(dx, dy) < 2 && !d.delta) return
    d.delta = { x: d.at.x + dx, y: d.at.y + dy }
    if (d.name) setPreview({ [d.name]: d.delta })
    else setPan({ x: pan.x + dx, y: pan.y + dy })
  }
  function finish() {
    const d = drag.current
    drag.current = null
    if (!d?.name) return
    if (d.delta) onChange({ ...design, positions: { ...pos, [d.name]: d.delta } })
    else choose(d.name)
    setPreview({})
  }
  function remove() {
    if (!sel) return
    if ('from' in sel) {
      change(changeEdge(nodes, sel.from, sel.to, null))
      return
    }
    const next = nodes
      .filter((n) => n.name !== sel.name)
      .map((n) => ({
        ...n,
        factors: n.factors.map((f) => f.filter((t) => t.name !== sel.name)).filter((f) => f.length),
      }))
    const nextPos = { ...pos }
    delete nextPos[sel.name]
    change(next, nextPos)
  }
  function rename() {
    if (!sel || !('name' in sel) || !validName) return
    const next = nodes.map((n) => ({
      ...n,
      name: n.name === sel.name ? edit : n.name,
      factors: n.factors.map((f) => f.map((t) => (t.name === sel.name ? { ...t, name: edit } : t))),
    }))
    const nextPos = { ...pos }
    delete nextPos[sel.name]
    change(next, { ...nextPos, [edit]: pos[sel.name] })
  }
  const validName = /^[A-Za-z0-9][A-Za-z0-9_]{0,63}$/.test(edit) && !nodes.some((n) => n.name === edit)
  function fit(reset = false) {
    const points = reset ? layout(nodes, {}) : pos
    const p = nodes.map(n => points[n.name])
    if (reset) {
      onChange({ ...design, positions: {} })
      clear()
    }
    if (!p.length) {
      setPan({ x: 0, y: 0 })
      setZoom(1)
      return
    }
    const loops = new Set(edges.filter(e => e.from === e.to).map(e => e.from))
    const left = Math.min(...p.map(q => q.x)) - r - 12
    const right = Math.max(...p.map(q => q.x)) + r + 12
    const top = Math.min(...nodes.map(n => points[n.name].y - (loops.has(n.name) ? 2.52 * (r + 4) : r))) - 12
    const bottom = Math.max(...p.map(q => q.y)) + r + 12
    setZoom(Math.min(1, 600 / (right - left), 480 / (bottom - top)))
    setPan({ x: 310 - (left + right) / 2, y: 250 - (top + bottom) / 2 })
  }
  // Fit an imported layout on first open, then preserve the camera while editing.
  useEffect(() => { fit() }, [])
  const box = [310 - 310 / zoom - pan.x, 250 - 250 / zoom - pan.y, 620 / zoom, 500 / zoom].join(' ')
  return (
    <div
      className={'canvas tool-' + tool}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Escape') clear()
        if (e.target instanceof HTMLInputElement) return
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault()
          remove()
        }
      }}
    >
      <div className="floating tools">
        {toolbar.map(([t, label, icon]) => (
          <button
            key={t}
            title={label}
            aria-label={label}
            aria-pressed={tool === t}
            onClick={() => {
              clear()
              setTool(t)
            }}
          >
            {icon}
          </button>
        ))}
        <span className="separator" />
        <button aria-label="Delete selection" title="Delete selection" disabled={!sel} onClick={remove}>
          <Trash2 size={17} />
        </button>
        <span className="separator" />
        <button aria-label="Undo" title="Undo" disabled={!undo} onClick={undo}>
          <Undo2 size={17} />
        </button>
        <button aria-label="Redo" title="Redo" disabled={!redo} onClick={redo}>
          <Redo2 size={17} />
        </button>
      </div>
      {tool !== 'move' && (
        <div className="canvas-hint">
          {tool === 'node'
            ? 'Click the canvas to place a node'
            : source
              ? 'Choose a target for ' + source + ' or click it again for a self-loop'
              : 'Choose a source node'}
        </div>
      )}
      {!nodes.length && tool === 'move' && (
        <button className="empty-canvas" onClick={() => insert({ x: 310, y: 250 })}>
          <CirclePlus size={28} />
          Add your first node
        </button>
      )}
      <svg
        ref={svg}
        id="network-canvas"
        xmlns="http://www.w3.org/2000/svg"
        viewBox={box}
        onPointerDown={(e) => begin(e)}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        aria-label="Network editor"
      >
        <Markers prefix="edge" />
        {edges.map(({ from, to, negative }, k) => {
          const path = route(
            pos[from],
            pos[to],
            r + 4,
            edges.some((t) => t.from === to && t.to === from),
            from === to,
          )
          const active = sel && 'from' in sel && sel.from === from && sel.to === to
          const label = from + (negative ? ' represses ' : ' activates ') + to
          return (
            <g
              key={k}
              role="button"
              aria-label={label}
              tabIndex={0}
              className="link-arc"
              onPointerDown={(e) => {
                e.stopPropagation()
                clear()
                select({ from, to, negative })
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') select({ from, to, negative })
              }}
            >
              <title>{label}</title>
              <path
                d={path}
                fill="none"
                stroke={active ? '#cfdef3' : 'transparent'}
                strokeWidth={16}
              />
              <path
                d={path}
                fill="none"
                stroke={strokes[+negative]}
                strokeWidth={nodes.length > 4 ? 2.7 : 3.25}
                markerEnd={'url(#edge' + (negative ? 'r' : 'a') + ')'}
              />
            </g>
          )
        })}
        {nodes.map(({ name }) => {
          const p = pos[name],
            active = source === name || (sel && 'name' in sel && sel.name === name)
          return (
            <g
              key={name}
              transform={`translate(${p.x} ${p.y})`}
              className="variable"
              tabIndex={0}
              role="button"
              aria-label={'Node ' + name}
              onPointerDown={(e) => {
                e.stopPropagation()
                begin(e as unknown as PointerEvent<SVGSVGElement>, name)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') choose(name)
              }}
            >
              <title>{name}</title>
              <circle r={r + 7} fill="#4a80c0" opacity={active ? 0.24 : 0} />
              <circle r={r} fill={nodeFill} stroke={nodeStroke} strokeWidth={active ? 4 : 2.5} />
              <text
                fontFamily="Inter Variable,Arial"
                fontSize={Math.max(10, Math.min(28, r * 0.68, (r * 2.75) / name.length))}
                textAnchor="middle"
                y="1"
                dominantBaseline="central"
                fontWeight="620"
                fill="#20384c"
              >
                {name.length > 10 ? name.slice(0, 9) + '…' : name}
              </text>
            </g>
          )
        })}
      </svg>
      {sel && (
        <div className="floating selection">
          {'name' in sel ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                rename()
              }}
            >
              <label>Node</label>
              <input
                aria-label="Rename node"
                value={edit}
                onChange={(e) => setEdit(e.target.value)}
                maxLength={64}
              />
              <button title="Apply name" disabled={!validName}>
                <Check size={16} />
              </button>
            </form>
          ) : (
            <>
              <b>
                {sel.from} {sel.negative ? '⊣' : '→'} {sel.to}
              </b>
              <select
                aria-label="Regulation sign"
                value={sel.negative ? 'r' : 'a'}
                onChange={(e) => change(changeEdge(nodes, sel.from, sel.to, e.target.value === 'r'))}
              >
                <option value="a">Activation</option>
                <option value="r">Repression</option>
              </select>
            </>
          )}
          <button className="remove" title="Delete" onClick={remove}>
            <Trash2 size={16} />
          </button>
          <button title="Clear" onClick={clear}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className="canvas-bottom">
        <div className="keys">
          <span>
            <i />
            Activation
          </span>
          <span>
            <i />
            Repression
          </span>
        </div>
        <div className="floating zoom">
          <button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.2, zoom - 0.15))}>
            <Minus size={16} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button aria-label="Zoom in" onClick={() => setZoom(Math.min(3, zoom + 0.15))}>
            <Plus size={16} />
          </button>
          <button title="Fit network" onClick={() => fit()}>
            <Maximize size={15} />
          </button>
          <button title="Reset layout" onClick={() => fit(true)}>
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
