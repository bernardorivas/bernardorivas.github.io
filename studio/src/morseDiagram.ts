import { number, save, type Morse } from './types'

const namespace = 'http://www.w3.org/2000/svg'
const shapes = new Set(['svg', 'g', 'title', 'text', 'tspan', 'polygon', 'polyline', 'path', 'ellipse', 'circle', 'rect', 'line'])

export function cellCount(size: number) {
  return '(' + number(size) + (size === 1 ? ' cell)' : ' cells)')
}

// Keep Graphviz geometry and the original result intact, including in older saved runs.
export function morseDiagram(graph: Morse, showCounts: boolean, interactive = false) {
  const tree = new DOMParser().parseFromString(graph.svg, 'image/svg+xml')
  const svg = tree.documentElement
  if (svg.localName !== 'svg') return null
  for (const element of tree.querySelectorAll('*')) {
    if (element.namespaceURI !== namespace || !shapes.has(element.localName) ||
        [...element.attributes].some(attr => /^(on|href$|style$)/i.test(attr.localName) || /url\s*\(/i.test(attr.value))) {
      return null
    }
    element.removeAttribute('id')
  }

  // Native node titles identify grades, which can differ from displayed Morse set IDs.
  const vertices = new Map(graph.vertices.map(v => [v.grade, v]))
  for (const node of svg.querySelectorAll('.node')) {
    const title = node.querySelector('title')
    const label = node.querySelector('text')
    const vertex = vertices.get(Number(title?.textContent))
    if (!title || !label || !vertex) return null
    const { id, grade, ranks, size } = vertex
    const index = '(' + ranks.join(', ') + ')'
    label.textContent = id + ' : ' + index
    title.textContent = `M${id} · Grade ${grade} · ${index}` + (showCounts ? ' ' + cellCount(size) : '')
    if (showCounts) {
      // A separate baseline fits the existing ellipse even for long rank vectors.
      const baseline = Number(label.getAttribute('y'))
      const cells = label.cloneNode(false) as SVGTextElement
      label.setAttribute('y', String(baseline - 6))
      label.setAttribute('font-size', '13')
      cells.setAttribute('y', String(baseline + 6))
      cells.setAttribute('font-size', '10.5')
      cells.textContent = cellCount(size)
      node.append(cells)
    }
    if (interactive) {
      node.setAttribute('role', 'button')
      node.setAttribute('tabindex', '0')
      node.setAttribute('aria-label', title.textContent)
      node.setAttribute('data-id', String(id))
    }
  }
  return svg
}

export function saveMorseDiagram(filename: string, graph: Morse, showCounts: boolean) {
  const svg = morseDiagram(graph, showCounts)
  if (svg) save(filename, new XMLSerializer().serializeToString(svg), 'image/svg+xml')
}
