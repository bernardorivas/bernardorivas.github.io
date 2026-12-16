import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'

const origin = 'https://api.example.org'

async function client(backend, mode = 'production') {
  const [bundle] = await build({
    configFile: false,
    mode,
    logLevel: 'error',
    define: { 'import.meta.env.VITE_API_ORIGIN': JSON.stringify(backend) },
    build: {
      lib: { entry: 'src/api.ts', formats: ['es'] },
      write: false,
    },
  })
  // A new module instance simulates reopening the tab with the same storage.
  const source = Buffer.from(bundle.output[0].code).toString('base64')
  return import('data:text/javascript;base64,' + source + '#' + crypto.randomUUID())
}

function setup(t, blocked = false) {
  const saved = new Map()
  const requests = []
  globalThis.localStorage = {
    getItem: name => saved.get(name) ?? null,
    setItem(name, value) {
      if (blocked) throw Error('Storage unavailable')
      saved.set(name, value)
    },
    removeItem: name => saved.delete(name),
  }
  globalThis.window = { confirm: () => true, location: { reload() {} } }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, ...init })
    return Response.json({ ok: true })
  })
  t.after(() => {
    delete globalThis.localStorage
    delete globalThis.window
  })
  return { saved, requests }
}

test('Pages cannot submit designs or access a local API', async t => {
  const { saved, requests } = setup(t)
  const pages = await client('', 'pages')
  assert.equal(pages.staticSite, true)
  await assert.rejects(pages.api('network', { spec: 'X : ~X' }), /on your computer/)
  assert.equal(requests.length, 0)
  assert.equal(saved.size, 0)
})

test('local research and offline imports require no access key', async t => {
  const { saved, requests } = setup(t)
  const local = await client('')
  assert.equal(local.hosted, false)
  await local.api('runs')
  assert.equal(requests[0].url, '/api/runs')
  assert.equal(requests[0].headers.has('Authorization'), false)
  assert.equal(saved.size, 0)
})

test('hosted requests, reports and new tabs use the same private browser key', async t => {
  const { saved, requests } = setup(t)
  const hosted = await client(origin)
  assert.equal(saved.size, 0)
  const config = { spec: 'X : ~X' }
  assert.deepEqual(await hosted.api('network', config), { ok: true })
  const auth = requests[0].headers.get('Authorization')
  assert.match(auth, /^Bearer [a-f0-9]{64}$/)
  assert.equal(requests[0].method, 'POST')
  assert.equal(requests[0].body, JSON.stringify(config))
  assert.equal(requests[0].url, origin + '/api/network')
  assert.equal(requests[0].credentials, 'omit')
  assert.equal(requests[0].redirect, 'error')
  const next = await client(origin)
  await next.request('runs/id/snapshot?index=47')
  assert.equal(requests[1].url, origin + '/api/runs/id/snapshot?index=47')
  assert.equal(requests[1].headers.get('Authorization'), auth)
  saved.set(next.storagePrefix + 'saved', '[]')
  saved.set(next.storagePrefix + 'draft', '{}')
  saved.set('site-setting', 'dark')
  next.forgetBrowser()
  assert.deepEqual([...saved.keys()], ['site-setting'])
  await next.api('runs')
  assert.notEqual(requests[2].headers.get('Authorization'), auth)
})

test('restricted storage keeps one ephemeral key per tab', async t => {
  const { requests } = setup(t, true)
  const hosted = await client(origin)
  assert.equal(hosted.remembersRuns(), false)
  await hosted.api('runs')
  await hosted.api('runs')
  await (await client(origin)).api('runs')
  const [a, b, c] = requests.map(req => req.headers.get('Authorization'))
  assert.equal(a, b)
  assert.notEqual(a, c)
})
