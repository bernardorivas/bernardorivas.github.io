/// <reference types="vite/client" />

const origin = import.meta.env.VITE_API_ORIGIN || ''
export const staticSite = import.meta.env.MODE === 'pages'
export const hosted = Boolean(origin)
export const storagePrefix = hosted ? 'dsgrn.' + origin + '.' : 'dsgrn.'
const keyName = storagePrefix + 'access'
let access: { key: string; persistent: boolean } | undefined

// Keep initialization lazy. Opening a standalone report must never touch browser storage.
function session() {
  if (access) return access
  try {
    const key = localStorage.getItem(keyName)
    if (key && /^[a-f0-9]{64}$/.test(key)) return (access = { key, persistent: true })
  } catch {
    // Storage can be unavailable in private browsing.
  }
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const key = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  access = { key, persistent: false }
  try {
    localStorage.setItem(keyName, key)
    access.persistent = true
  } catch {
    // Use the in-memory key for this tab only.
  }
  return access
}

export function watchAccess() {
  if (!hosted) return
  const current = session()
  function changed(event: StorageEvent) {
    if ((event.key === keyName || event.key === null) && event.newValue !== current.key) {
      window.location.reload()
    }
  }
  function restored(event: PageTransitionEvent) {
    if (event.persisted) window.location.reload()
  }
  window.addEventListener('storage', changed)
  window.addEventListener('pageshow', restored)
  return () => {
    window.removeEventListener('storage', changed)
    window.removeEventListener('pageshow', restored)
  }
}

export function remembersRuns() {
  return hosted && session().persistent
}

export function forgetBrowser() {
  if (!hosted || !window.confirm(
    'Remove the draft, saved designs and access to all previous runs from this browser? ' +
    'Export anything you need first. The server will still retain runs for up to 7 days.',
  )) return
  try {
    localStorage.removeItem(storagePrefix + 'draft')
    localStorage.removeItem(storagePrefix + 'saved')
    localStorage.removeItem(keyName)
  } catch {
    if (session().persistent) {
      window.alert('Could not clear Studio data. Clear site data in your browser before leaving.')
      return
    }
  }
  access = undefined
  window.location.reload()
}

export async function request(path: string, data?: unknown) {
  if (staticSite) throw Error('Run Studio on your computer to compute new results.')
  const headers = new Headers()
  if (hosted) headers.set('Authorization', 'Bearer ' + session().key)
  if (data !== undefined) headers.set('Content-Type', 'application/json')
  const res = await fetch(origin + '/api/' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })
  if (!res.ok) {
    const { detail } = await res.json().catch(() => ({ detail: 'Server unavailable. Try again later.' }))
    throw Error(Array.isArray(detail) ? detail.map((e) => e.msg).join(' · ') : detail || res.statusText)
  }
  return res
}

export async function api<T>(path: string, data?: unknown): Promise<T> {
  return (await request(path, data)).json()
}
