import type { Field } from './types'

export type Cell = Field['cells'][number]
export type Point = { x: number; y: number; depth: number }
export type Face = { corners: Point[]; cell: Cell; rgb: number[]; opacity: number }
export type Camera = { yaw: number; pitch: number; zoom: number; dx: number; dy: number }
export const initial: Camera = { yaw: -1.065, pitch: 0.63, zoom: 1, dx: 0, dy: 0 }
export const boundary = (i: number) => Math.floor(3 * i / 2)
export const center = (i: number) => (boundary(i) + boundary(i + 1)) / 2
export const indices = [0, 1, 2]

export function projection(camera: Camera, width: number, height: number, sizes: number[], showBoundary: boolean) {
  const { yaw, pitch, dx, dy, zoom } = camera
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch)
  const basis = [
    { x: -sy, y: sp * cy, depth: cp * cy },
    { x: cy, y: sp * sy, depth: cp * sy },
    { x: 0, y: -cp, depth: sp },
  ]
  const inset = showBoundary ? 0 : 1
  const low = boundary(inset)
  const high = sizes.map(n => boundary(n - inset))
  const origin = high.map(n => (n + low) / 2)
  const span = (axis: 'x' | 'y') => basis.reduce((s, b, i) => s + Math.abs(b[axis]) * (high[i] - low), 0)
  const scale = zoom * Math.max(1, Math.min((width - 80) / span('x'), (height - 76) / span('y')))
  function project(v: number[]): Point {
    let x = width / 2 + dx, y = height / 2 + dy + 6, depth = 0
    for (let i = 0; i < 3; i++) {
      const offset = v[i] - origin[i]
      x += scale * offset * basis[i].x
      y += scale * offset * basis[i].y
      depth += offset * basis[i].depth
    }
    return { x, y, depth }
  }
  return { project, basis, scale, low, high, inset, origin }
}
export type Projection = ReturnType<typeof projection>

export function boxes(cells: Cell[], axes: number[], weights?: Map<number, number>) {
  const bins = new Map<string, number>()
  const max = weights ? Math.max(1, ...weights.values()) : 1
  const list = cells.filter(c => c.morse !== null).map(cell => {
    const coords = axes.map(k => cell.coords[k])
    const key = coords.join(',')
    const index = bins.get(key) ?? 0
    bins.set(key, index + 1)
    return { cell, coords, index, key }
  })
  return list.map(({ cell, coords, index, key }) => {
    const lo = coords.map(boundary), hi = coords.map(i => boundary(i + 1))
    // Partition a projected bin into equal strips when several Morse sets occupy it.
    const strip = (hi[0] - lo[0]) / bins.get(key)!
    lo[0] += strip * index
    hi[0] = lo[0] + strip
    const middle = lo.map((n, i) => (n + hi[i]) / 2)
    const corners = Array.from({ length: 8 }, (_, mask) =>
      lo.map((n, i) => middle[i] + ((mask & (1 << i) ? hi[i] : n) - middle[i]) * 0.965))
    const weight = Math.sqrt((weights?.get(cell.id) ?? 1) / max)
    return { corners, middle, weight, cell }
  })
}

export function faces(model: ReturnType<typeof boxes>, view: Projection, selected: number | null, color: (id: number) => string) {
  const result: Face[] = []
  const visible = view.basis.map((b, i) => {
    const start = b.depth > 0 ? 1 << i : 0
    const a = 1 << ((i + 1) % 3), c = 1 << ((i + 2) % 3)
    return [start, start | a, start | a | c, start | c]
  })
  // An orthographic ray moving toward the viewer is monotone along each grid axis.
  const ordered = model.map(box => ({ box, depth: view.project(box.middle).depth }))
  ordered.sort((a, b) => a.depth - b.depth)
  for (const { box: { corners, weight, cell } } of ordered) {
    const vertices = corners.map(view.project)
    const value = parseInt(color(cell.morse!).slice(1), 16)
    const base = [value >> 16, (value >> 8) & 255, value & 255]
    const active = selected === null || selected === cell.morse
    const opacity = active ? 0.34 + (selected === null ? 0.49 : 0.62) * weight : 0.045
    for (const i of indices) {
      if (Math.abs(view.basis[i].depth) < 0.001) continue
      const rgb = base.map(n => Math.round(i === 2 ? n * 0.78 + 56 : n * (i ? 0.94 : 0.73)))
      result.push({ cell, corners: visible[i].map(k => vertices[k]), rgb, opacity })
    }
  }
  return result
}

export function pick(faces: Face[], x: number, y: number) {
  let faint: Cell | null = null
  for (let i = faces.length - 1; i >= 0; i--) {
    const { corners: [a, b, , c], cell } = faces[i]
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y
    const det = bx * cy - by * cx
    const u = ((x - a.x) * cy - (y - a.y) * cx) / det
    const v = ((y - a.y) * bx - (x - a.x) * by) / det
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
      if (faces[i].opacity >= 0.1) return cell
      faint ??= cell
    }
  }
  return faint
}

export function transitions(cells: Cell[], edges: Field['edges'], axes: number[]) {
  const byId = new Map(cells.map(c => [c.id, c]))
  const directed = new Set(edges.map(([a, b]) => a + ':' + b))
  return edges.flatMap(([a, b]) => {
    const from = byId.get(a), to = byId.get(b)
    const double = directed.has(b + ':' + a)
    if (!from || !to || (double && a > b)) return []
    const src = axes.map(k => center(from.coords[k]))
    const dst = axes.map(k => center(to.coords[k]))
    const delta = dst.map((v, i) => v - src[i])
    const adjacent = axes.reduce((s, k) => s + Math.abs(to.coords[k] - from.coords[k]), 0) === 1
    const point = axes.map((k, i) => adjacent && delta[i] !== 0
      ? boundary(Math.max(from.coords[k], to.coords[k])) : (src[i] + dst[i]) / 2)
    return [{ from, to, double, point, delta, adjacent }]
  })
}

const round = (v: number) => Math.round(v * 10) / 10
export const xy = (p: Point) => round(p.x) + ',' + round(p.y)

export function arrowPaths(arrows: ReturnType<typeof transitions>, view: Projection, selected: number | null) {
  const layers = indices.map(() => ({ single: '', double: '', loop: '' }))
  const depth = view.project(view.basis.map((b, i) => b.depth > 0 ? view.high[i] : view.low)).depth
  const radius = Math.min(16, view.scale * 0.24)
  for (const { from, to, double, point, delta, adjacent } of arrows) {
    if (selected !== null && selected !== from.morse && selected !== to.morse) continue
    const p = view.project(point)
    const paths = layers[p.depth < -0.2 * depth ? 0 : p.depth > 0.2 * depth ? 2 : 1]
    if (from.id === to.id) {
      const r = round(radius * 0.67)
      paths.loop += 'M' + round(p.x + r) + ',' + round(p.y) + 'a' + r + ',' + r +
        ' 0 1 1 -' + r + ',-' + r + 'l-' + round(r * 0.4) + ',-' + round(r * 0.38) +
        'm' + round(r * 0.4) + ',' + round(r * 0.38) + 'l-' + round(r * 0.4) + ',' + round(r * 0.48)
      continue
    }
    const component = (key: keyof Point) => delta.reduce((s, n, i) => s + n * view.basis[i][key], 0)
    const x = component('x'), y = component('y')
    const length = Math.hypot(x, y)
    const normalized = length / Math.hypot(...delta)
    const key = double ? 'double' : 'single'
    if (normalized < (adjacent ? 0.12 : 0.015)) {
      // End-on transitions use the standard dot (toward) and cross (away) convention.
      const r = round(radius * 0.39)
      const mark = (a: number, b: number) => round(p.x + r * a) + ',' + round(p.y + r * b)
      paths[key] += 'M' + mark(-1, 0) + 'a' + r + ',' + r + ' 0 1 0 ' + round(2 * r) + ',0a' +
        r + ',' + r + ' 0 1 0 -' + round(2 * r) + ',0'
      if (double || component('depth') < 0) paths[key] += 'M' + mark(-0.6, -0.6) + 'L' + mark(0.6, 0.6) + 'M' + mark(-0.6, 0.6) + 'L' + mark(0.6, -0.6)
      if (double || component('depth') > 0) paths[key] += 'M' + xy(p) + 'h0.1'
      continue
    }
    const half = adjacent ? radius * Math.max(normalized, 0.42) : 0.4 * view.scale * length
    const size = Math.min(half, radius)
    const at = (u: number, v: number) => round(p.x + (u * x - v * y) / length) + ',' + round(p.y + (u * y + v * x) / length)
    const head = (s: number) => {
      const base = s * (half - size * 0.62)
      return 'M' + at(base, -size * 0.46) + 'L' + at(s * half, 0) + 'L' + at(base, size * 0.46)
    }
    paths[key] += 'M' + at(-half, 0) + 'L' + at(half, 0) + head(1) + (double ? head(-1) : '')
  }
  return layers
}
