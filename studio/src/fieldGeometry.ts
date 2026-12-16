import type { Field, Morse } from './types'

type Cells = Field['cells']
type Projection = { coords: number[]; counts: Map<number, number>; total: number }
type Goal = 'sets' | 'support' | 'separation' | 'transitions'
type Slice = { axes: number[]; fixed: number[]; score: number }

const product = (shape: number[]) => shape.reduce((n, width) => n * width, 1)
const dimensions = (shape: number[]) => shape.map((_, k) => k)

// Both layouts vary the first coordinate fastest. Only PyCHomP includes a right fringe and lower-dimensional cells.
function encode(coords: number[], shape: number[], axes: number[]) {
  return axes.reduceRight((i, k) => i * shape[k] + coords[k], 0)
}

function decode(i: number, shape: number[]) {
  return shape.map(width => {
    const x = i % width
    i = Math.floor(i / width)
    return x
  })
}

export function nativeId(coords: number[], shape: number[]): number {
  return shape.reduceRight((i, width, k) => i * (width + 1) + coords[k], 2 ** shape.length - 1)
}

export function supportCells(field: Field, morse?: Morse): Cells {
  if (!field.sliced) return field.cells.filter(cell => cell.morse !== null)
  const padded = field.shape.map(n => n + 1)
  const size = product(padded)
  const start = (2 ** padded.length - 1) * size
  const cells: Cells = []
  for (const vertex of morse?.vertices ?? []) {
    for (const id of vertex.support) {
      if (!Number.isSafeInteger(id) || id < start || id >= start + size) continue
      const coords = decode(id - start, padded)
      if (coords.every((x, k) => x < field.shape[k])) {
        cells.push({ id, coords, grade: vertex.grade, morse: vertex.id })
      }
    }
  }
  return cells
}

function visible(coords: number[], shape: number[], showBoundary: boolean) {
  const inset = showBoundary ? 0 : 1
  return coords.every((x, k) => x >= inset && x < shape[k] - inset)
}

export function projectSupport(
  cells: Cells, axes: number[], shape: number[], showBoundary: boolean, selected: number | null,
): Projection[] {
  const bins = new Map<number, Projection>()
  for (const { coords, morse } of cells) {
    if (morse === null || (selected !== null && selected !== morse) || !visible(coords, shape, showBoundary)) continue
    const key = encode(coords, shape, axes)
    let bin = bins.get(key)
    if (!bin) {
      bin = { coords, counts: new Map(), total: 0 }
      bins.set(key, bin)
    }
    bin.counts.set(morse, (bin.counts.get(morse) ?? 0) + 1)
    bin.total++
  }
  return [...bins.values()]
}

function* choices(n: number, width: number, axes: number[] = []): Generator<number[]> {
  if (axes.length === width) yield axes
  else for (let k = (axes.at(-1) ?? -1) + 1; k <= n - width + axes.length; k++) {
    yield* choices(n, width, [...axes, k])
  }
}

// Dense cuts use the exact Manhattan distance transform instead of quadratic pair enumeration.
function separation(a: Cells, b: Cells, axes: number[], shape: number[], area: number) {
  let distance = area
  if (a.length * b.length <= area) {
    for (const x of a) for (const y of b) {
      let d = 0
      for (const k of axes) d += Math.abs(x.coords[k] - y.coords[k])
      distance = Math.min(distance, d)
    }
  } else {
    const d = new Int32Array(area).fill(area)
    for (const x of a) d[encode(x.coords, shape, axes)] = 0
    let stride = 1
    for (const k of axes) {
      const block = stride * shape[k]
      for (let base = 0; base < area; base += block) {
        for (let i = base + stride; i < base + block; i++) d[i] = Math.min(d[i], d[i - stride] + 1)
        for (let i = base + block - stride - 1; i >= base; i--) d[i] = Math.min(d[i], d[i + stride] + 1)
      }
      stride = block
    }
    for (const y of b) distance = Math.min(distance, d[encode(y.coords, shape, axes)])
  }
  return distance
}

// Convert explicit edges and compact exceptions to the same unpadded endpoint indices.
function transitions(field: Field, shape: number[], boundary: boolean) {
  const edges: [number, number][] = []
  if (!field.sliced) {
    const axes = dimensions(shape)
    const ids = new Map<number, number>()
    for (const { coords, id } of field.cells) {
      if (visible(coords, shape, boundary)) ids.set(id, encode(coords, shape, axes))
    }
    for (const [x, y] of field.edges) {
      const a = ids.get(x), b = ids.get(y)
      if (a !== undefined && b !== undefined) edges.push([a, b])
    }
    return { edges, masks: new Uint32Array(0) }
  }
  const volume = field.volume
  if (!volume || volume.masks.length !== product(shape) || shape.length > 15) return null
  const masks = new Uint32Array(volume.masks.length)
  const inset = boundary ? 0 : 1
  for (let i = 0; i < masks.length; i++) {
    let q = i, bits = volume.masks[i]
    for (let k = 0; k < shape.length; k++) {
      const x = q % shape[k]
      q = Math.floor(q / shape[k])
      if (x < inset || x >= shape[k] - inset) {
        bits = 0
        break
      }
      if (x === inset) bits &= ~(1 << (2 * k))
      if (x === shape[k] - inset - 1) bits &= ~(2 << (2 * k))
    }
    masks[i] = bits
  }
  for (const [a, b] of volume.extra ?? []) {
    if (visible(decode(a, shape), shape, boundary) && visible(decode(b, shape), shape, boundary)) edges.push([a, b])
  }
  return { edges, masks }
}

function transitionScores(
  data: NonNullable<ReturnType<typeof transitions>>, shape: number[], axes: number[], fixed: number[],
) {
  const scores = new Map<number, number>()
  const key = (i: number) => encode(decode(i, shape), shape, fixed)
  for (const [a, b] of data.edges) {
    const start = key(a)
    if (start === key(b)) scores.set(start, (scores.get(start) ?? 0) + 1)
  }
  const mask = axes.reduce((bits, k) => bits | (3 << (2 * k)), 1 << (2 * shape.length))
  const strides = fixed.map(k => product(shape.slice(0, k)))
  for (let i = 0; i < data.masks.length; i++) {
    let bits = data.masks[i] & mask
    if (!bits) continue
    let index = 0
    for (let j = fixed.length - 1; j >= 0; j--) {
      const width = shape[fixed[j]]
      index = index * width + Math.floor(i / strides[j]) % width
    }
    let count = 0
    for (; bits; bits &= bits - 1) count++
    scores.set(index, (scores.get(index) ?? 0) + count)
  }
  return scores
}

// Limit synchronous work. An incomplete search must never be presented as an optimum.
const maxVisits = 10_000_000

export function bestSlice(
  support: Cells, shape: number[], width: 2 | 3, showBoundary: boolean, goal: Goal,
  selected: number | null, second: number | null, field?: Field,
  onLimit?: () => void,
): Slice | null {
  const limit = () => {
    onLimit?.()
    return null
  }
  const n = shape.length
  if (n < width || shape.some(k => !Number.isSafeInteger(k) || k <= 0)) return null
  if (n > 15 || !Number.isSafeInteger(product(shape))) return limit()
  if (goal === 'support' && selected === null) return null
  if (goal === 'separation' && (selected === null || second === null || selected === second)) return null
  const cuts = [...choices(n, width)]
  let data = null
  let cells: Cells = []
  if (goal === 'transitions') {
    if (!field) return null
    const size = field.sliced
      ? (field.volume?.masks.length ?? 0) + (field.volume?.extra?.length ?? 0)
      : field.cells.length + field.edges.length
    if (size * cuts.length > maxVisits) return limit()
    data = transitions(field, shape, showBoundary)
    if (!data) return null
  } else {
    if (support.length > maxVisits) return limit()
    cells = support.filter(({ coords, morse }) => morse !== null && visible(coords, shape, showBoundary) &&
      (goal === 'sets' || morse === selected || (goal === 'separation' && morse === second)))
    if (!cells.length) return null
    if (cells.length * cuts.length > maxVisits) return limit()
  }
  let best: Slice | null = null
  let remaining = maxVisits
  for (const axes of cuts) {
    const fixed = dimensions(shape).filter(k => !axes.includes(k))
    const scores = data ? transitionScores(data, shape, axes, fixed) : new Map<number, number>()
    if (!data) {
      const groups = new Map<number, Cells>()
      for (const cell of cells) {
        const key = encode(cell.coords, shape, fixed)
        const group = groups.get(key)
        if (group) group.push(cell)
        else groups.set(key, [cell])
      }
      const area = product(axes.map(k => shape[k]))
      for (const [key, group] of groups) {
        if (goal === 'sets') scores.set(key, new Set(group.map(c => c.morse)).size)
        else if (goal === 'support') scores.set(key, group.length)
        else {
          const a = group.filter(c => c.morse === selected), b = group.filter(c => c.morse === second)
          if (!a.length || !b.length) continue
          remaining -= Math.min(area, a.length * b.length)
          if (remaining < 0) return limit()
          scores.set(key, separation(a, b, axes, shape, area))
        }
      }
    }
    // Ties prefer lexicographic axes, then the smallest first-coordinate-fastest fixed index.
    let winner = -1
    let score: number = best?.score ?? 0
    for (const [key, value] of scores) {
      if (value > score || (value === score && key < winner)) {
        score = value
        winner = key
      }
    }
    if (winner >= 0) {
      const coords = shape.map(b => Math.floor(b / 2))
      const values = decode(winner, fixed.map(k => shape[k]))
      fixed.forEach((k, j) => { coords[k] = values[j] })
      best = { axes, fixed: coords, score }
    }
  }
  return best
}
