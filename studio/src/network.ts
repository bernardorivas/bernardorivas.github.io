import templates from './examples.json'
import { storagePrefix } from './api'

export type Point = { x: number; y: number }
export type Input = { name: string; negative: boolean }
export type Variable = { name: string; essential: boolean; boolean: boolean; factors: Input[][] }
export type Design = { name: string; spec: string; positions: Record<string, Point> }
export const examples: Design[] = templates.map(template => ({ ...template, positions: {} }))
export function parse(spec: string): Variable[] {
  // Let an unfinished expression remain editable. The API validates the model.
  const result: Variable[] = []
  for (const line of spec.split(/\r?\n/)) {
    const [name, logic, flag] = line.split(':').map((t) => t.trim())
    if (!/^[A-Za-z0-9][A-Za-z0-9_]*$/.test(name) || result.some((n) => n.name === name)) continue
    const factors: Input[][] = []
    let sum = false,
      negative = false
    for (const token of (logic || '').match(/[A-Za-z0-9_]+|[+~]/g) || []) {
      if (token === '+') {
        sum = true
        continue
      }
      if (token === '~') {
        negative = true
        continue
      }
      if (!sum || !factors.length) factors.push([])
      factors.at(-1)!.push({ name: token, negative })
      sum = negative = false
    }
    const flags = (flag || '').replace(/[ \t]+/g, '')
    result.push({ name, essential: flags.includes('E'), boolean: flags.includes('B'), factors })
  }
  return result
}
export function serialize(nodes: Variable[]) {
  return nodes
    .map((n) => {
      const factors = n.factors
        .filter((f) => f.length)
        .map((f) => f.map((i) => (i.negative ? '~' : '') + i.name).join(' + '))
      const logic = factors.length === 1 ? factors[0] : factors.map((f) => '(' + f + ')').join('')
      const flags = (n.boolean ? 'B' : '') + (n.essential ? 'E' : '')
      return (n.name + ' : ' + logic + (flags ? ' : ' + flags : '')).trim()
    })
    .join('\n')
}
// A checkbox edit must leave user-entered factor grouping, line order and other rows alone.
export function setFlag(spec: string, target: string | null, flag: 'E' | 'B', checked: boolean) {
  return spec.split('\n').map(line => {
    const [node, expression, suffixText = '', ...extra] = line.split(':')
    if (expression === undefined || (target && node.trim() !== target) || extra.length) return line
    if (/[^EB \t]/.test(suffixText)) return line
    const flags = new Set(suffixText.replace(/[ \t]/g, ''))
    if (checked) flags.add(flag)
    else flags.delete(flag)
    const suffix = (flags.has('B') ? 'B' : '') + (flags.has('E') ? 'E' : '')
    return (node + ':' + expression).trimEnd() + (suffix ? ' : ' + suffix : '')
  }).join('\n')
}
export function connections(nodes: Variable[]) {
  return nodes.flatMap((n) =>
    n.factors
      .flat()
      .filter((input) => nodes.some((v) => v.name === input.name))
      .map((input) => ({ from: input.name, to: n.name, negative: input.negative })),
  )
}
export function changeEdge(nodes: Variable[], from: string, to: string, negative: boolean | null) {
  return nodes.map((n) => {
    if (n.name !== to) return n
    const exists = n.factors.flat().some((i) => i.name === from)
    const factors = n.factors
      .map((f) =>
        f.flatMap((i) => (i.name !== from ? [i] : negative === null ? [] : [{ name: from, negative }])),
      )
      .filter((f) => f.length)
    if (!exists && negative !== null) factors.push([{ name: from, negative }])
    return { ...n, factors }
  })
}
// Keep the native node order for parameter indexing. The interior node removes a crossing in EMT.
const emtLayout: Record<string, Point> = {
  TGF: { x: 86, y: 84 }, Ovol2: { x: 492, y: 58 }, Zeb1: { x: 491, y: 222 },
  miR34: { x: 469, y: 441 }, Snail1: { x: 192, y: 425 }, miR200: { x: 234, y: 215 },
}
export function layout(nodes: Variable[], positions: Record<string, Point>) {
  const n = nodes.length,
    radius = n < 5 ? 170 : 198
  const emt = n === 6 && nodes.every(v => Object.hasOwn(emtLayout, v.name))
  return Object.fromEntries(
    nodes.map((v, i) => {
      const angle = n === 2 ? i * Math.PI + Math.PI : (2 * Math.PI * i) / n - Math.PI / 2
      const p = Object.hasOwn(positions, v.name) ? positions[v.name] : emt ? emtLayout[v.name] : null
      return [
        v.name,
        p ??
          (n === 1
            ? { x: 310, y: 250 }
            : {
                x: 310 + radius * Math.cos(angle),
                y: (n === 2 ? 284 : 250) + radius * 0.88 * Math.sin(angle),
              }),
      ]
    }),
  ) as Record<string, Point>
}
export function store<T>(key: string, value: T) {
  try {
    localStorage.setItem(storagePrefix + key, JSON.stringify(value))
  } catch {
    /* Session still works if storage is disabled. */
  }
}
export function restore<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(storagePrefix + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
