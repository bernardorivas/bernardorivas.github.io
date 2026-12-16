import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const { VITE_API_ORIGIN: origin } = loadEnv(mode, process.cwd(), 'VITE_')
  const pages = mode === 'pages'
  if (pages && origin) throw Error('The static Pages build cannot connect to an API.')
  if (origin) {
    const url = new URL(origin)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.origin !== origin || !(url.protocol === 'https:' || (loopback && url.protocol === 'http:'))) {
      throw Error('VITE_API_ORIGIN must be an HTTPS origin without a trailing slash, or a local HTTP origin.')
    }
  }

  return {
    base: pages || origin ? '/dsgrn/' : '/',
    plugins: [
      react(),
      (pages || origin) && {
        name: 'studio-hosted-policy',
        apply: 'build',
        transformIndexHtml() {
          return [{
            tag: 'meta',
            injectTo: 'head-prepend',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; " +
                "style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src " +
                (pages ? "'self'" : origin),
            },
          }]
        },
      },
    ],
    build: { license: { fileName: 'licenses.md' } },
    server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  }
})
