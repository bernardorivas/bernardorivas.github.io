// Run the published JavaScript and example reports from disk. jsdom has no layout or GPU.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { JSDOM, VirtualConsole } from 'jsdom'
import { point49 } from './sample_fixture.mjs'

const directory = process.argv[2] || '../out/dsgrn'
const site = 'https://bernardorivas.com/dsgrn/'
const errors = []
const log = new VirtualConsole().on('jsdomError', e => errors.push(e)).on('error', e => errors.push(e))
const { window } = new JSDOM(await readFile(join(directory, 'index.html'), 'utf8'), {
  url: site, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: log,
})
const find = selector => window.document.querySelector(selector)
const all = selector => [...window.document.querySelectorAll(selector)]
const button = (text, selector = 'button') => all(selector).find(b => b.textContent.trim() === text)
Object.assign(window, { Blob, DecompressionStream, Response, XMLHttpRequest: undefined, WebSocket: undefined })
window.ResizeObserver = class {
  observe() {}
  disconnect() {}
}
window.HTMLCanvasElement.prototype.getContext = () => null
window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true }

const examples = ['mixed-2', 'repressilator', 'emt-6d'].map(id => 'examples/' + id + '.b64')
const loaded = new Set()
window.fetch = async (target, init) => {
  try {
    const url = new URL(target, site)
    const path = examples.find(name => site + name === url.href)
    assert.ok(path, 'Unexpected network request to ' + url.href)
    assert.equal(init?.method ?? 'GET', 'GET')
    loaded.add(path)
    return new Response(await readFile(join(directory, path)))
  } catch (error) {
    errors.push(error)
    throw error
  }
}
let saved
window.URL.createObjectURL = blob => { saved = blob; return 'blob:network' }
window.URL.revokeObjectURL = () => {}
window.HTMLAnchorElement.prototype.click = function () { assert.equal(this.href, 'blob:network') }

async function wait(description, predicate) {
  const end = Date.now() + 15000
  while (true) {
    if (errors.length) throw errors[0]
    const match = predicate()
    if (match) return match
    if (Date.now() > end) throw Error('Timed out waiting for ' + description)
    await sleep(25)
  }
}

const draft = 'A : ~B\nB : A'
const editor = () => find('textarea[aria-label="Network specification"]')
const nav = text => button(text, 'nav button')
async function example(id, index, count) {
  nav('Explore examples').click()
  const choice = await wait(id, () => find('dialog button[data-example="' + id + '"]'))
  choice.click()
  await parameter(index, count)
  assert.ok(window.location.hash)
}
async function importFile(data) {
  button('Import file').click()
  const input = await wait('import picker', () => find('dialog input[type=file]'))
  const file = new File([JSON.stringify(data)], 'network.json')
  Object.defineProperty(input, 'files', { value: [file] })
  input.dispatchEvent(new window.Event('change', { bubbles: true }))
}
async function boundary(inside, allCells) {
  const show = find('input[aria-label="Show boundary"]')
  const counts = ([cells, edges]) => all('.phase-cell').length === cells &&
    find('.phase-status').textContent.includes(cells + ' cells · ' + edges + ' transitions')
  assert.ok(!show.checked && counts(inside))
  const first = find('.phase-cell').getAttribute('aria-label')
  show.click()
  await wait('boundary cells and arrows', () => counts(allCells))
  show.click()
  await wait('interior cells restored', () => counts(inside))
  assert.equal(find('.phase-cell').getAttribute('aria-label'), first)
}
function selectView(label, value) {
  const box = find('.phase-view select[aria-label="' + label + '"]')
  assert.ok(box && !box.disabled, label)
  box.value = value
  assert.equal(box.value, value)
  box.dispatchEvent(new window.Event('change', { bubbles: true }))
}
const status = text => find('.phase-status')?.textContent.includes(text)
const key = name => find('.cube-viewport').dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true }))
const chooseMorse = id => find('.native-morse .node[data-id="' + id + '"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
async function colors(value, label) {
  const select = find('select[aria-label="Graph coloring"]')
  select.value = value
  select.dispatchEvent(new window.Event('change', { bubbles: true }))
  await wait('coloring ' + value, () => all('.color-key span').some(item => item.textContent === label))
}
async function parameter(index, count) {
  await wait('parameter ' + index, () => find('#parameter')?.value === String(index) &&
    all('.native-morse svg .node').length === count && find('.phase-view'))
}
const counts = () => find('input[aria-label="Show cell counts"]')
const labels = () => all('.native-morse .node text').map(t => t.textContent)
async function svgLabels() {
  button('SVG').click()
  const svg = new window.DOMParser().parseFromString(await saved.text(), 'image/svg+xml')
  assert.ok(!svg.querySelector('[role="button"], .selected, .dimmed'))
  return [...svg.querySelectorAll('.node text')].map(t => t.textContent)
}
async function back() {
  button('Back to editor').click()
  await wait('restored draft', () => editor()?.value === draft && !window.location.hash)
}

try {
  const policy = find('meta[http-equiv="Content-Security-Policy"]').content
  assert.match(policy, /(?:^|;\s*)connect-src 'self'(?:;|$)/)
  const source = find('script[type=module]').src
  assert.ok(source.startsWith(site))
  const path = source.slice(site.length)
  assert.match(path, /^assets\/[\w.-]+\.js$/)
  window.eval(await readFile(join(directory, path), 'utf8'))
  const spec = await wait('network editor', editor)
  assert.ok(nav('Design'))
  assert.equal(all('.link-arc circle').length, 0)
  assert.equal(new Set(all('.variable > circle:last-of-type').map(c => c.getAttribute('stroke'))).size, 1)
  for (const [flag, size] of [['essential', '196'], ['boolean', '16'], ['essential', '144'], ['boolean', '1,600']]) {
    find('input[aria-label="All nodes ' + flag + '"]').click()
    await wait('template size ' + size, () => find('.count-panel strong')?.textContent === size)
  }
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(spec, draft)
  spec.dispatchEvent(new window.Event('input', { bubbles: true }))
  await wait('edited node', () => find('[aria-label="Node A"]'))
  await sleep(500) // Allow any debounced validation to trigger the network guard.

  nav('Compute locally').click()
  const download = await wait('Studio ZIP', () => find('dialog a[download]'))
  assert.equal(download.href, site + 'DSGRN-Studio.zip')
  assert.ok(all('dialog a').some(a => a.href === 'http://127.0.0.1:3000/'))
  button('Network JSON', 'dialog button').click()
  const original = JSON.parse(await saved.text())
  assert.equal(original.spec, draft)
  find('dialog button[aria-label="Close"]')?.click()
  await wait('dialog closed', () => !find('dialog'))

  const design = { name: 'Test', spec: 'A : ~B :B\nB : A : EB', positions: { A: { x: 141, y: 255 } } }
  await importFile(design)
  await wait('imported flags', () => editor()?.value === design.spec)
  assert.equal(find('[aria-label="Node A"]').getAttribute('transform'), 'translate(141 255)')
  assert.ok(find('[aria-label="All nodes essential"]').indeterminate)
  assert.ok(find('[aria-label="All nodes boolean"]').checked)
  button('Export').click()
  const exportDesign = await wait('JSON export', () => find('.export-list button'))
  exportDesign.click()
  assert.deepEqual(JSON.parse(await saved.text()), design)
  await wait('export closed', () => !find('dialog'))
  await importFile(original)
  await wait('restored network', () => editor()?.value === draft)
  await importFile({ ...design, nodes: [{ id: 0, neighbors: [1] }, { id: 1, neighbors: [0] }], edges: 1 })
  const open = await wait('open saved graph', () => button('Open graph'))
  open.click()
  await wait('read-only graph', () => find('.archive-graph canvas'))
  await back()

  await example('mixed-2', 47, 4)
  assert.equal(counts().checked, false)
  assert.deepEqual(labels().sort(), ['0 : (1, 0, 0)', '1 : (1, 0, 0)', '2 : (0, 0, 0)', '3 : (0, 1, 0)'])
  assert.deepEqual(await svgLabels(), labels())
  assert.ok(!find('.graph-caption').textContent.includes('Size'))
  assert.ok(!find('.native-morse .node[data-id="2"]').getAttribute('aria-label').includes('cell'))
  button('Parameter JSON').click()
  const record = JSON.parse(await saved.text())
  assert.equal(record.morse.vertices.find(v => v.id === 2).size, 8)
  assert.ok(!window.document.body.textContent.includes('Phase space'))
  assert.ok(all('.panel-top h2').some(h => h.textContent === 'Cubical complex'))
  await boundary([25, 43], [49, 87])
  assert.equal(find('select[aria-label="Graph coloring"]').value, 'none')
  assert.match(find('.results-head').textContent, /1,600 of 1,600 parameters · 5,600 edges/)
  const scope = find('select[aria-label="Graph scope"]')
  scope.value = 'all'
  scope.dispatchEvent(new window.Event('change', { bubbles: true }))
  await wait('full graph', () => find('canvas[role="application"]')?.getAttribute('aria-label').includes('1600 parameters'))
  await colors('essential', 'Essential')
  assert.equal(all('.color-key span').length, 2)
  await colors('minimal', '4')
  assert.equal(all('.color-key span').length, 4)
  await colors('type', '12')
  assert.equal(all('.color-key span').length, 13)
  const graph = find('canvas[role="application"]')
  find('[aria-label="Rotate graph right"]').click()
  await wait('rotated plot', () => graph.getAttribute('aria-label').includes('Rotation 15 degrees'))
  graph.dispatchEvent(new window.KeyboardEvent('keydown', { key: '[', bubbles: true }))
  await wait('keyboard rotation', () => graph.getAttribute('aria-label').includes('Rotation 0 degrees'))
  scope.value = 'regions'
  scope.dispatchEvent(new window.Event('change', { bubbles: true }))
  await colors('essential', 'Mixed region')
  find('.native-morse .node').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  await wait('linked rook field', () => find('.phase-view [aria-pressed="true"]'))
  const chosen = () => find('.native-morse .node[aria-pressed="true"]')?.dataset.id
  const originalSelection = chosen()
  counts().click()
  await wait('counts in labels', () => labels().includes('(8 cells)'))
  assert.equal(labels().filter(t => t === '(1 cell)').length, 3)
  assert.match(find('.native-morse .node[data-id="2"]').getAttribute('aria-label'), /Grade 1 .*\(8 cells\)/)
  assert.deepEqual(await svgLabels(), labels())
  assert.equal(chosen(), originalSelection)
  assert.ok(find('.phase-view [aria-pressed="true"]'))
  counts().click()
  await wait('hidden counts', () => labels().length === 4)
  assert.equal(chosen(), originalSelection)
  assert.deepEqual(await svgLabels(), labels())
  button('Parameter JSON').click()
  assert.deepEqual(JSON.parse(await saved.text()), record)
  for (const [index, total] of [[48, 3], [49, 2]]) {
    find('button[title="Next result"]').click()
    await parameter(index, total)
  }
  assert.deepEqual(labels().sort(), ['0 : (1, 0, 0)', '1 : (0, 0, 0)'])
  counts().click()
  await wait('Morse sets for parameter 49', () => labels().includes('(14 cells)'))
  assert.deepEqual(labels().sort(), ['(1 cell)', '(14 cells)', '0 : (1, 0, 0)', '1 : (0, 0, 0)'])
  assert.deepEqual(await svgLabels(), labels())
  assert.equal(button('Sample'), undefined)
  button('Locate sample').click()
  const sampleText = await wait('offline lookup', () => find('dialog textarea'))
  button('Use example').click()
  await wait('filled example', () => sampleText.value.length)
  assert.deepEqual(JSON.parse(sampleText.value).Parameter, point49)
  button('Enter values').click()
  await wait('individual coordinates', () => all('.lookup-grid input').length === 12)
  button('Find parameter').click()
  await wait('example matched', () => find('.lookup-match')?.textContent.includes('Parameter #49'))
  button('JSON').click()
  await wait('restored JSON', () => find('dialog textarea'))
  function paste(values) {
    const text = JSON.stringify({ Parameter: values, id: 999 })
    const current = find('dialog textarea')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(current, text)
    current.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  paste({ ...point49, 'T[X->X]': 2 })
  await wait('lookup ready', () => !button('Find parameter').disabled)
  button('Find parameter').click()
  await wait('boundary warning', () => find('.lookup [role=alert]')?.textContent.includes('boundary'))
  paste({ ...point49, 'T[X->X]': 1.98 })
  await wait('cleared warning', () => !find('.lookup [role=alert]'))
  button('Find parameter').click()
  await wait('matched neighbor', () => find('.lookup-match')?.textContent.includes('Parameter #50'))
  assert.ok(!button('Compute here'))
  button('Open result').click()
  await wait('opened result', () => find('#parameter')?.value === '50' && !find('.lookup'))
  await back()

  await example('repressilator', 13, 2)
  assert.match(find('.results-head').textContent, /27 of 27 parameters · 54 edges/)
  assert.ok(status('27 cells · 67 transitions'))
  assert.equal(all('.cube-viewport polygon').length, 13 * 3)
  const points = () => find('.cube-viewport polygon')?.getAttribute('points')
  const start = points()
  key('ArrowLeft')
  await wait('3D rotation', () => points() !== start)
  find('button[aria-label="Reset 3D view"]').click()
  await wait('camera reset', () => points() === start)
  key(']')
  await wait('keyboard cell focus', () => status('Grade'))
  key('Enter')
  await wait('3D Morse selection', () => chosen() !== undefined)
  key('Escape')
  await wait('clear 3D selection', () => chosen() === undefined)
  assert.ok(!find('input[aria-label="Arrows"]').checked)
  find('input[aria-label="Arrows"]').click()
  await wait('3D arrows', () => find('.cube-single path'))
  selectView('Clip along axis', '2')
  await wait('clipping', () => status('18 cells · 41 transitions'))
  selectView('View mode', 'gallery')
  await wait('parallel slices', () => all('.phase-layer').length === 3)
  assert.equal(all('.phase-cell').length, 27)
  button('Z = 1').click()
  await wait('open plane', () => status('9 cells · 12 transitions'))
  await back()

  await example('emt-6d', 0, 4)
  assert.equal(counts().checked, false)
  counts().click()
  await wait('EMT label', () => labels().includes('(7,306 cells)'))
  assert.ok(status('147 cells · 351 transitions'))
  selectView('View mode', 'plane')
  await wait('EMT default plane', () => all('.phase-cell').length === 21)
  await boundary([21, 33], [45, 77])
  selectView('View mode', 'project2')
  await wait('projected support', () => status('7,309 support cells · 21 occupied bins'))
  assert.ok(!find('input[aria-label="Arrows"]'))
  assert.ok(find('[aria-label="M3 at (1, 1), 324 support cells"]'))
  selectView('View mode', 'project3')
  await wait('3D projection', () => find('[aria-label^="3D Morse support"]'))
  assert.ok(!find('input[aria-label="Arrows"]'))
  selectView('View mode', 'cube')
  await wait('return to cube', () => status('147 cells · 351 transitions'))
  chooseMorse(1)
  await wait('follow M1', () => find('[aria-label="Fixed Ovol2"]')?.value === '1' && status('Morse set 1'))
  selectView('Find slice', '0')
  await wait('impossible pair', () => find('.phase-note')?.textContent.includes('No shared 3D slice'))
  selectView('Find slice', '2')
  await wait('separate sets', () => find('.phase-note')?.textContent.includes('distance 7'))
  find('[aria-label="Clear Morse selection"]').click()
  await wait('three-set slice', () => status('147 cells · 380 transitions'))
  selectView('Find slice', 'transitions')
  await wait('largest transition count', () => status('245 cells · 910 transitions'))
  selectView('Find slice', 'sets')
  await wait('most sets', () => status('147 cells · 380 transitions'))
  find('button[title="Next result"]').click()
  await parameter(5390784, 5)
  assert.ok(counts().checked && labels().includes('(4,296 cells)'))
  assert.ok(status('147 cells · 351 transitions'))
  selectView('View mode', 'plane')
  await wait('EMT second plane', () => all('.phase-cell').length === 21)
  await boundary([21, 33], [45, 77])
  await back()
  assert.deepEqual([...loaded], examples)
  assert.deepEqual(errors, [])
  console.log('Studio Pages DOM smoke test passed.')
} finally {
  window.close()
}
