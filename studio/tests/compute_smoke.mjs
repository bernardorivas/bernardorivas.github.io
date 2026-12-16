// Exercise the downloaded app or optional hosted preview with a disposable database on loopback.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { JSDOM, VirtualConsole } from 'jsdom'
import { point49 } from './sample_fixture.mjs'

const hosted = process.argv[2] === '--hosted'
const site = new URL(hosted ? 'http://127.0.0.1:8915/dsgrn/' : 'http://127.0.0.1:3000/')
if (!hosted && process.env.STUDIO_TEST_PORT) site.port = process.env.STUDIO_TEST_PORT
const backend = hosted ? new URL('http://127.0.0.1:8916') : site
for (const url of [site, backend]) {
  assert.equal(url.hostname, '127.0.0.1', 'Only run this check against local test servers.')
}

async function asset(url) {
  assert.equal(url.origin, site.origin)
  assert.ok(url.pathname.startsWith(site.pathname))
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.status, 200, 'Failed to load ' + url.pathname)
  return response.text()
}

const errors = []
const log = new VirtualConsole().on('jsdomError', e => errors.push(e)).on('error', e => errors.push(e))
const { window } = new JSDOM(await asset(site), {
  url: site.href,
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  virtualConsole: log,
})
const { document } = window
const find = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const button = label => all('button').find(b => b.textContent.trim() === label)
window.ResizeObserver = class {
  observe() {}
  disconnect() {}
}
window.HTMLCanvasElement.prototype.getContext = () => null
window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
let saved
window.Blob = Blob
window.URL.createObjectURL = b => { saved = b; return 'blob:studio' }
window.URL.revokeObjectURL = () => {}
window.HTMLAnchorElement.prototype.click = function () { assert.equal(this.href, 'blob:studio') }

let bearer
window.fetch = async (target, init) => {
  try {
    const url = new URL(target, site)
    assert.equal(url.origin, backend.origin, 'The bundle must use the local test API.')
    assert.ok(url.pathname.startsWith('/api/'))
    const headers = new Headers(init.headers)
    if (hosted) {
      bearer ??= headers.get('Authorization')
      assert.match(bearer, /^Bearer [0-9a-f]{64}$/)
      assert.ok(headers.get('Authorization') === bearer, 'Browser key changed during the study.')
    } else {
      assert.equal(headers.has('Authorization'), false)
    }
    assert.equal(init.credentials, 'omit')
    headers.set('Origin', site.origin)
    const response = await fetch(url, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(30000) })
    assert.equal(response.headers.get('access-control-allow-origin'), hosted ? site.origin : null)
    return response
  } catch (error) {
    errors.push(error)
    throw error
  }
}

async function wait(description, predicate, timeout = 10000) {
  const end = Date.now() + timeout
  while (true) {
    if (errors.length) throw errors[0]
    const match = predicate()
    if (match) return match
    if (Date.now() >= end) {
      throw Error('Timed out waiting for ' + description + '. ' + document.body.textContent.slice(0, 900))
    }
    await sleep(25)
  }
}

async function click(label) {
  const target = await wait(label, () => {
    const b = button(label)
    return b && !b.disabled && b
  })
  target.click()
}

// Use the native setter so React sees the same input event as a user edit.
function fill(input, text) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, text)
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
}

function select(label, value) {
  const input = find('select[aria-label="' + label + '"]')
  input.value = value
  input.dispatchEvent(new window.Event('change', { bubbles: true }))
}

try {
  if (!hosted) {
    const runs = await fetch(new URL('/api/runs', site), { redirect: 'error' })
    assert.deepEqual(await runs.json(), [], 'Only run this check with an empty test database.')
  }
  const script = find('script[type=module]')
  window.eval(await asset(new URL(script.src)))
  await wait('Mixed-2', () => find('.count-panel strong')?.textContent === '1,600')
  assert.equal(find('.site-link')?.getAttribute('href'), hosted ? '/software/' : undefined)
  const spec = find('textarea[aria-label="Network specification"]')
  const mixed = spec.value
  for (const [flag, size] of [['boolean', '144'], ['essential', '16'], ['boolean', '196'], ['essential', '1,600']]) {
    find('input[aria-label="All nodes ' + flag + '"]').click()
    await wait('logic count ' + size, () => find('.count-panel strong')?.textContent === size)
  }
  assert.equal(spec.value, mixed)
  fill(spec, 'X : ~Z')
  await wait('invalid input', () => find('.invalid')?.textContent.includes('Unknown input Z'))
  assert.ok(button('Configure computation').disabled)
  fill(spec, mixed)
  await click('Configure computation')
  await click('Custom IDs')
  fill(await wait('parameter list', () => find('input[placeholder^="e.g."]')), '27, 47')
  for (const name of ['Connection matrices', 'Sheaf cohomology']) {
    const option = all('button.output').find(b => b.querySelector('b')?.textContent === name)
    option.click()
    await wait(name, () => option.getAttribute('aria-checked') === 'true')
  }
  await wait('two selected parameters', () => find('.summary-count')?.textContent.includes('2 parameters'))
  await click('Run computation')
  const nodes = '.native-morse svg .node'
  await wait('native diagrams', () => all(nodes).length === 3, 60000)
  const counts = () => find('input[aria-label="Show cell counts"]')
  const countLabels = () => all(nodes + ' text').filter(t => / cells?\)$/.test(t.textContent))
  assert.ok(!counts().checked && countLabels().length === 0)
  assert.match(find('.results-head').textContent, /2 of 1,600 parameters · 1 edge/)
  assert.match(find('.parameter-graph canvas').getAttribute('aria-label'), /Selected parameter 27/)
  assert.match(find('.cohomology').textContent, /dim H⁰ = 3dim H¹ = 0/)
  const selected = '.phase-view [aria-pressed="true"]'
  all(nodes)[2].dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  await wait('linked rook field', () => all(selected).length === 1)
  await click('Clear selection')
  await wait('cleared selection', () => !find(selected))
  counts().click()
  await wait('cell counts', () => countLabels().length === 3)
  await click('Compare')
  await wait('shared face', () => find('.chips')?.textContent.includes('M0 + M2'))
  await wait('counts on both sides of the face', () => counts().checked && countLabels().length === 7)
  counts().click()
  await wait('compact comparison', () => countLabels().length === 0 && all(nodes).length === 7)
  assert.match(find('.crossing').textContent, /Inequality change/)
  await click('Swap')
  await wait('parameter 47', () => find('#parameter').value === '47' && button('GF(2) matrices'))
  await click('GF(2) matrices')
  await wait('restriction matrices', () => all('.tables table').length === 2)
  await click('Matrix')
  await wait('connection matrix', () => find('.matrix-body')?.textContent.includes('generators'))
  await click('Runs')
  await wait('saved study', () => find('dialog .history-item')?.textContent.includes('Mixed-2'))
  assert.equal(all('dialog .history-item').length, 1)
  assert.equal(Boolean(button('Forget this browser')), hosted)
  find('dialog button[aria-label="Close"]').click()

  await click('Settings')
  await click('Full graph')
  await wait('full selection', () => find('.summary-count')?.textContent.includes('1,600 parameters'))
  await click('Run computation')
  await wait('complete Mixed-2', () => find('.results-head')?.textContent.includes('5,600 edges'), 190000)
  assert.match(find('.results-head').textContent, /13 types · 45 regions/)
  const graphLabel = () => find('canvas[role="application"]')?.getAttribute('aria-label')
  select('Graph scope', 'all')
  await wait('all parameter markers', () => graphLabel()?.includes('1600 parameters'))
  find('button[title="Next result"]').click()
  await wait('linked next result', () => graphLabel()?.includes('Selected parameter 1.'))
  select('Graph scope', 'regions')
  await wait('collapsed regions', () => graphLabel()?.includes('45 regions'))
  await click('Locate sample')
  fill(await wait('lookup text', () => find('dialog textarea')), JSON.stringify({ Parameter: point49, id: 27 }))
  await click('Find parameter')
  await wait('located parameter', () => find('.lookup-match')?.textContent.includes('Parameter #49Region 3'))
  await click('Open result')
  await wait('opened parameter 49', () => find('#parameter').value === '49' && all(nodes).length === 2)
  await click('Sample')
  await wait('sampling controls', () => find('select[aria-label="Sampling method"]'))
  await click('Add constraint')
  await wait('constraint editor', () => find('select[aria-label="Left variable 1"]'))
  select('Left variable 1', 'T[X->X]')
  fill(find('input[aria-label="Multiplier 1"]'), '2.5')
  select('Sampling method', 'ranges')
  await click('Calculate ranges')
  await wait('coordinate ranges', () => find('.sample-values')?.textContent.includes('Supremum'), 30000)
  await click('Sample JSON')
  const exported = JSON.parse(await saved.text())
  assert.equal(exported.Parameter['T[X->X]'], 2.5)
  assert.equal(exported.id, 49)
  find('[aria-label="Remove constraint 1"]').click()
  select('Sampling method', 'pair')
  await click('Draw samples')
  await wait('paired samples', () => all('select[aria-label="Sample"] option').length === 2, 30000)
  await click('Show coverage on graph')
  await wait('highlighted pair', () => find('.color-key')?.textContent.includes('Compatible'))
  assert.equal(find('select[aria-label="Graph coloring"]').value, 'coverage')
  await click('Clear coverage')
  await wait('original colors', () => find('select[aria-label="Graph coloring"]').value === 'none')
  await click('Sample')
  await click('New computation')
  await wait('attached draw', () => find('.lookup-match')?.textContent.includes('#49'))
  await click('Design')
  await click('Import file')
  const picker = await wait('file picker', () => find('dialog input[type=file]'))
  Object.defineProperty(picker, 'files', { value: [new File([JSON.stringify({ Parameter: point49 })], 'point.json')] })
  picker.dispatchEvent(new window.Event('change', { bubbles: true }))
  await click('Locate sample')
  await wait('imported sample', () => find('.lookup-match')?.textContent.includes('#49'))
  await click('Run computation')
  await wait('saved sample in results', () => find('#parameter')?.value === '49' && all(nodes).length === 2 &&
    find('select[aria-label="Parameter notation"]')?.value === 'Sample values', 30000)
  assert.match(find('.order-table').textContent, /T\[X->X\]2\.5/)

  await click('Design')
  all('button.template').find(b => b.querySelector('span').textContent === 'EMT 6D').click()
  await wait('EMT network', () => find('.count-panel strong')?.textContent === '21,563,136')
  await click('Configure computation')
  assert.equal(button('One parameter').getAttribute('aria-pressed'), 'true')
  await click('Full graph')
  await wait('EMT selection limit', () => find('.run-summary .alert'))
  assert.ok(button('Run computation').disabled)
  await click('One parameter')
  for (const [index, count] of [['0', 4], ['5390784', 5]]) {
    if (index !== '0') await click('Settings')
    const input = await wait('single ID', () => find('input[inputmode="numeric"]'))
    fill(input, index)
    await click('Run computation')
    await wait('EMT parameter ' + index, () => find('#parameter')?.value === index && all(nodes).length === count, 60000)
    await wait('EMT volume', () => find('.cube-viewport') && find('.phase-status').textContent.includes('147 cells · 351 transitions'))
    select('View mode', 'plane')
    await wait('EMT slice', () => all('.phase-cell').length === 21)
    select('Horizontal axis', '2')
    await wait('new plane', () => find('[aria-label="Cubical complex on Snail1 and Zeb1"]'), 35000)
    await click('Sample')
    await click('Draw samples')
    await wait('EMT sample', () => find('.sample-values')?.textContent.includes('T[TGF->Snail1]'), 30000)
    await click('Sample JSON')
    const sample = JSON.parse(await saved.text())
    assert.equal(sample.id, +index)
    await click('Locate sample')
    fill(await wait('EMT lookup text', () => find('dialog textarea')), JSON.stringify(sample))
    await click('Find parameter')
    await wait('matched EMT parameter', () => find('.lookup-match b')?.textContent === 'Parameter #' + index)
    await click('Open result')
  }
  assert.deepEqual(errors, [])
  console.log((hosted ? 'Hosted' : 'Local') + ' Studio DOM smoke test passed.')
} finally {
  window.close()
}
