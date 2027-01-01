import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import source from './public/sw.js?raw'
import mainSource from '../../../wwwroot/sw.js?raw'

/** یک مرورگر خیلی کوچک: caches مشترک و شبکه‌ای که می‌شود قطعش کرد. */
const ORIGIN = 'https://rugs.test'
let stores: Map<string, Map<string, Response>>
let network: (url: string) => Promise<Response>

const caches = {
  keys: async () => [...stores.keys()],
  delete: async (k: string) => stores.delete(k),
  match: async () => undefined,
  open: async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>()
    stores.set(name, store)
    return {
      addAll: async (requests: (Request | string)[]) => {
        for (const r of requests) store.set(urlOf(r), await network(urlOf(r)))
      },
      match: async (r: Request | string) => store.get(urlOf(r)),
    }
  },
}
const urlOf = (r: Request | string | URL) => new URL(r instanceof Request ? r.url : r, ORIGIN).href

type Handler = (event: Record<string, unknown>) => void

function start(text: string, path: string) {
  const handlers: Record<string, Handler> = {}
  const self = {
    location: { href: `${ORIGIN}${path}`, origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
  }
  new Function('self', 'caches', 'fetch', text)(self, caches, (r: Request | string) => network(urlOf(r)))
  return {
    async run(type: 'install' | 'activate') {
      let work: Promise<unknown> = Promise.resolve()
      handlers[type]({ waitUntil: (p: Promise<unknown>) => { work = p } })
      await work
    },
    /** null یعنی worker کاری با این درخواست نداشته و مرورگر خودش می‌رود سراغ شبکه. */
    get(pathname: string, method = 'GET'): Promise<Response> | null {
      let answer: Promise<Response> | null = null
      handlers.fetch({ request: new Request(ORIGIN + pathname, { method }), respondWith: (p: Promise<Response>) => { answer = p } })
      return answer
    },
  }
}

const notebook = (version: string, files = ['index.html', `assets/index-${version}.js`]) =>
  start(source.replace('__BALEDAY_VERSION__', version).replace("['__BALEDAY_FILES__']", JSON.stringify(files)), '/baleday/sw.js')

const text = async (r: Promise<Response> | null) => (r ? (await r).clone().text() : null)

beforeEach(() => {
  stores = new Map()
  network = async (url) => new Response(`net:${url.slice(ORIGIN.length)}`)
})
afterEach(() => { vi.useRealTimers() })

describe('service worker دفتر', () => {
  it('بعد از نصب، صفحه و فایل‌هایش بی‌شبکه باز می‌شوند', async () => {
    const sw = notebook('a')
    await sw.run('install')
    await sw.run('activate')
    network = async () => { throw new TypeError('offline') }
    for (const path of ['/baleday/index.html', '/baleday/']) expect(await text(sw.get(path))).toBe('net:/baleday/index.html')
    expect(await text(sw.get('/baleday/assets/index-a.js'))).toBe('net:/baleday/assets/index-a.js')
  })

  it('صفحه با شبکه همیشه تازه است، با خطای سرور یا شبکهٔ کند نسخهٔ کش‌شده', async () => {
    const sw = notebook('a')
    await sw.run('install')
    network = async () => new Response('new')
    expect(await text(sw.get('/baleday/index.html'))).toBe('new')
    network = async () => new Response('bad gateway', { status: 502 })
    expect(await text(sw.get('/baleday/index.html'))).toBe('net:/baleday/index.html')

    vi.useFakeTimers()
    network = () => new Promise(() => undefined)
    const slow = text(sw.get('/baleday/index.html'))
    await vi.advanceTimersByTimeAsync(4000)
    expect(await slow).toBe('net:/baleday/index.html')
  })

  it('API، سامانه و POST از کنارش رد می‌شوند', () => {
    const sw = notebook('a')
    for (const path of ['/api/baleday/session', '/', '/dist/main.js']) expect(sw.get(path)).toBeNull()
    expect(sw.get('/baleday/index.html', 'POST')).toBeNull()
  })

  it('نسخهٔ نو کش قبلی خودش را پاک می‌کند، نه کش سامانه را', async () => {
    stores.set('rugs-static-v6', new Map())
    await notebook('a').run('install')
    const next = notebook('b')
    await next.run('install')
    await next.run('activate')
    expect([...stores.keys()].sort()).toEqual(['baleday-b', 'rugs-static-v6'])
  })
})

describe('service worker سامانه', () => {
  it('با به‌روز شدنش کش دفتر را پاک نمی‌کند', async () => {
    stores.set('baleday-a', new Map())
    stores.set('rugs-static-v1', new Map())
    const main = start(mainSource, '/sw.js')
    await main.run('install')
    await main.run('activate')
    const keys = [...stores.keys()]
    expect(keys).toContain('baleday-a')
    expect(keys).not.toContain('rugs-static-v1')
    expect(keys).toHaveLength(2)
  })
})
