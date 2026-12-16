export type Product = 'field' | 'morse' | 'matrix' | 'continuation' | 'cohomology'
export type Point = Record<string, number>
export type Scope = 'single' | 'neighbors' | 'factor' | 'subset' | 'all'
export type Factor = { name: string; logic: number; order: number; essential: boolean; boolean?: boolean }
export type Info = {
  spec: string
  names: string[]
  size: number
  dimension: number
  boxes: number
  topCells: number
  cells: number
  factors: Factor[]
}
export type Config = {
  point?: Point
  name: string
  spec: string
  scope: Scope
  seed: number
  indices: number[]
  axis: number
  level: number
  prune: boolean
  products: Product[]
}
export type Estimate = { count: number; edges: number; seconds: number; memoryMB: number; bytes: number }
export type Job = {
  id: string
  config: Config
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
  done: number
  total: number
  stage: string
  error: string | null
  elapsed: number
  created: number
}
export type SummaryNode = {
  coverage?: 'Compatible' | 'Excluded' | 'Unresolved' | 'Untested' | 'Mixed region'
  id: number
  neighbors: number[]
  essential?: boolean
  sinks?: number
  kind?: number
  region?: number
  sets?: number
}
export type Face = {
  a: number
  b: number
  columns: { grade: number; cells: number; left: number[]; right: number[] }[]
}
export type Continuation = {
  edges: Face[]
  cohomology: { h0: number; h1: number; c0: number; c1: number; rank: number; boundary: number } | null
}
export type Result = {
  nodes: SummaryNode[]
  edges: number
  info: Info
  continuation?: Continuation
  types: number
  regions: number
}
export type Field = {
  shape: number[]
  cells: { id: number; coords: number[]; grade: number; morse: number | null }[]
  edges: [number, number][]
  sliced: boolean
  axes: number[]
  fixed: number[]
  volume?: { grades: number[]; masks: number[]; extra?: [number, number][] }
}
export type Vertex = {
  id: number
  grade: number
  size: number
  ranks: number[]
  support: number[]
  sink: boolean
}
export type Morse = { vertices: Vertex[]; edges: [number, number][]; sinks: number; svg: string; renderError?: string }
export type Matrix = {
  generators: { id: number; grade: number; degree: number; boundary: number[] }[]
  edges: [number, number][]
}
export type Detail = {
  Parameter?: Point
  id: number
  orders: string
  named: string
  inequalities: string[]
  code: string
  hex: string[]
  neighbors: number[]
  field?: Field
  morse?: Morse
  matrix?: Matrix
}
export function save(name: string, body: string, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export const number = (n: number) => n.toLocaleString('en-US')
export function duration(seconds: number) {
  if (seconds < 1) return (seconds * 1000).toFixed(0) + ' ms'
  if (seconds < 60) return seconds.toFixed(1) + ' s'
  if (seconds < 3600) return (seconds / 60).toFixed(1) + ' min'
  return (seconds / 3600).toFixed(1) + ' h'
}
