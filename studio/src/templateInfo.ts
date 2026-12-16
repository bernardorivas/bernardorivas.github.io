import logic from '../examples/logic.json'
import networks from '../examples/networks.json'
import type { Info } from './types'

function signature(spec: string) {
  if (spec.length > 16384 || /[^\t\r\n -~]/.test(spec)) return null
  const lines: string[] = []
  const flags: (keyof typeof logic[number])[] = []
  for (const line of spec.split(/[\r\n]+/)) {
    if (!line.trim()) continue
    const parts = line.split(':')
    if (parts.length < 2 || parts.length > 3) return null
    let flag = parts[2]?.replace(/[ \t]/g, '') ?? ''
    if (flag === 'EB') flag = 'BE'
    if (parts.length === 3 && !flag) return null
    if (flag !== '' && flag !== 'E' && flag !== 'B' && flag !== 'BE') return null
    flags.push(flag)
    // Ignore spaces around tokens, but do not turn a split identifier into a valid name.
    const tokens = parts[1].match(/[A-Za-z0-9_]+|[^ \t]/g)
    lines.push(parts[0].trim() + ':' + (tokens ?? []).join(' '))
  }
  return { key: lines.join('\n'), flags }
}

const keys = networks.map(info => signature(info.spec)?.key)

export function templateInfo(spec: string): Info | null {
  const parsed = signature(spec)
  if (!parsed) return null
  const index = keys.indexOf(parsed.key)
  if (index < 0) return null
  const info = networks[index]
  const factors = info.factors.map((factor, i) => {
    const flag = parsed.flags[i]
    return {
      ...factor,
      logic: logic[index][flag][i],
      essential: flag.includes('E'),
      boolean: flag.includes('B'),
    }
  })
  const size = factors.reduce((total, factor) => total * factor.logic * factor.order, 1)
  return Number.isSafeInteger(size) && size > 0 ? { ...info, spec, factors, size } : null
}
