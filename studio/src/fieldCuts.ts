import type { Field, Morse } from './types'
import { nativeId, projectSupport } from './fieldGeometry'

export type Cut = Pick<Field, 'cells' | 'edges'>
export type Clip = { axis: number; value: number; side: 'below' | 'above' }

export function inside(coords: number[], shape: number[]) {
  return coords.every((v, k) => v > 0 && v < shape[k] - 1)
}

export function induced(field: Cut, keep: (coords: number[]) => boolean): Cut {
  const cells = field.cells.filter(c => keep(c.coords))
  const ids = new Set(cells.map(c => c.id))
  return { cells, edges: field.edges.filter(([a, b]) => ids.has(a) && ids.has(b)) }
}

// Volume addresses omit the fringe. Cell IDs use the padded PyCHomP strides.
function unpack(field: Field, morse: Morse | undefined, axes: number[], fixed: number[]): Cut {
  const { shape, volume } = field
  const { grades, masks, extra } = volume!
  const byGrade = new Map(morse?.vertices.map(v => [v.grade, v.id]))
  const strides = [1]
  for (const n of shape) strides.push(strides.at(-1)! * n)
  const cells: Field['cells'] = []
  const edges: Field['edges'] = []
  const ids = new Map<number, number>()
  const point = [...fixed]
  const count = axes.reduce((p, k) => p * shape[k], 1)
  for (let i = 0; i < count; i++) {
    let q = i
    for (const k of axes) {
      point[k] = q % shape[k]
      q = Math.floor(q / shape[k])
    }
    const address = point.reduce((s, x, k) => s + x * strides[k], 0)
    const id = nativeId(point, shape)
    const grade = grades[address]
    ids.set(address, id)
    cells.push({ id, grade, coords: [...point], morse: byGrade.get(grade) ?? null })
  }
  function connect(from: number, to: number) {
    const a = ids.get(from)
    const b = ids.get(to)
    if (a !== undefined && b !== undefined) edges.push([a, b])
  }
  for (const [p, id] of ids) {
    const mask = masks[p]
    if (mask & (1 << (2 * shape.length))) edges.push([id, id])
    for (const k of axes) {
      if (mask & (1 << (2 * k))) connect(p, p - strides[k])
      if (mask & (2 << (2 * k))) connect(p, p + strides[k])
    }
  }
  // Some native transitions change several coordinates simultaneously.
  for (const [a, b] of extra ?? []) connect(a, b)
  return { cells, edges }
}

export function section(field: Field, morse: Morse | undefined, axes: number[], fixed: number[],
                        showBoundary: boolean, clip?: Clip): Cut {
  const source = field.volume ? unpack(field, morse, axes, fixed) : field
  return induced(source, coords =>
    coords.every((v, k) => axes.includes(k) || v === fixed[k]) &&
    (showBoundary || inside(coords, field.shape)) &&
    (!clip || (clip.side === 'below' ? coords[clip.axis] <= clip.value : coords[clip.axis] >= clip.value)))
}

// Render one colored part per distinct set in each occupied projection bin.
// These view-local IDs never label a real cell or serve as transition endpoints.
export function projection(support: Field['cells'], axes: number[], shape: number[], showBoundary: boolean, selected: number | null) {
  const bins = projectSupport(support, axes, shape, showBoundary, selected)
  const weights = new Map<number, number>()
  const parts = new Map<number, { index: number; count: number }>()
  const cells: Field['cells'] = []
  let total = 0, peak = 0
  for (const { coords, counts } of bins) {
    let index = 0
    for (const [morse, n] of counts) {
      const id = cells.length
      cells.push({ id, coords, grade: -1, morse })
      parts.set(id, { index: index++, count: counts.size })
      weights.set(id, n)
      peak = Math.max(n, peak)
      total += n
    }
  }
  return { cells, edges: [] as Field['edges'], weights, parts, peak, total, size: bins.length }
}
