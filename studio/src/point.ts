import type { Detail, Point } from './types'

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// IDs in uploaded files are deliberately ignored. The coordinates determine membership.
export function parsePoint(text: string, names: string[], spec: string): Point {
  if (!text.trim() || text.length > 65536) throw Error('Enter a sample up to 64 KiB.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw Error('Expected a JSON object with numerical values for the named parameters.')
  }
  if (record(data)) {
    const source = record(data.network) ? data.network.spec : data.spec
    const normalize = (s: string) => s.trim().split(/\r?\n/).filter(l => l.trim()).map(l => l.replace(/\s/g, '')).join('\n')
    if (typeof source === 'string' && normalize(source) !== normalize(spec))
      throw Error('This sample belongs to a different network. Load its network in Design first.')
    data = data.Parameter ?? data.values ?? data
  }
  if (!record(data)) throw Error('Choose one named parameter vector.')
  const extra = Object.keys(data).find(k => !names.includes(k))
  if (extra) throw Error('Unknown parameter ' + extra.slice(0, 144) + '.')
  const values: Point = {}
  for (const name of names) {
    const value = data[name]
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
      throw Error('Enter a positive finite number for ' + name + '.')
    values[name] = value
  }
  return values
}

const variable = /[LUTB]\[[a-zA-Z0-9_]+(?:->[a-zA-Z0-9_]*)?\]/g

export function reportNames(detail: Detail) {
  return [...new Set(detail.inequalities.join(' ').match(variable))].sort()
}

// Evaluate the saved native comparisons without executing the strings as code.
// Using log coordinates keeps products within range for very small or large inputs.
export function locateInReport(offline: Record<number, Detail>, point: Point): number {
  const cache = new Map<string, number>()
  function evaluate(expression: string) {
    if (expression === '0') return -Infinity
    if (cache.has(expression)) return cache.get(expression)!
    const terms = expression.match(/\([^()]+\)|[LUTB]\[[^\]]+\]/g)
    if (!terms || terms.join('').replaceAll(' ', '') !== expression.replaceAll(' ', ''))
      throw Error('Unsupported expression in this report. Locate the sample in the local app.')
    let value = 0
    for (const term of terms) {
      const factors = term.startsWith('(') ? term.slice(1, -1).split(' + ') : [term]
      const values = factors.map(name => point[name])
      const max = Math.max(...values)
      value += Math.log(max) + Math.log(values.reduce((s, x) => s + x / max, 0))
    }
    if (!Number.isFinite(value)) throw Error('Incomplete parameter data in this report.')
    cache.set(expression, value)
    return value
  }
  let boundary = ''
  for (const detail of Object.values(offline)) {
    let tie = ''
    const match = detail.inequalities.every(line => {
      const parts = line.split(' < ')
      if (parts.length < 2) throw Error('Incomplete inequalities in this report.')
      for (let j = 1; j < parts.length; j++) {
        const gap = evaluate(parts[j]) - evaluate(parts[j - 1])
        if (gap < -1e-12) return false
        if (gap <= 1e-12) tie = parts[j - 1] + ' = ' + parts[j]
      }
      return true
    })
    if (match && !tie) return detail.id
    if (match) boundary = tie
  }
  if (boundary) throw Error('On or near the boundary at ' + boundary + '.')
  throw Error('No matching parameter in this report. Use the local app to search the full graph and check the network flags.')
}
