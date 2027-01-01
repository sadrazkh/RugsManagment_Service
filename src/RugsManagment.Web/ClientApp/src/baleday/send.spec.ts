import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRows, emptySpec, newDoc, type BaleDoc } from './model'
import { checkSend, sendToSystem } from './send'

/**
 * سامانهٔ کوچک ساختگی با همان قاعده‌های ImportService: ثبت فقط از حالت بازبینی‌شده و با نسخهٔ درست، فایل یکسان
 * `duplicateOf` می‌گیرد، و شماره‌ای که در محموله‌ای است خطا می‌شود.
 */
class FakeSystem {
  jobs: { id: string; text: string; status: number; version: number; shipment: number | null }[] = []
  shipments = 0
  calls: string[] = []
  /** پیش از جواب هر درخواست؛ می‌تواند پاسخ دیگری بدهد یا خطا بیندازد. `after` یعنی کار انجام شده ولی جواب نمی‌رسد. */
  disturb: (path: string, count: number) => Response | 'before' | 'after' | null = () => null
  errors: { serial: string; code: string; message: string }[] = []
  missingLines = 0

  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const path = url.replace(/^\/api\/(imports|baleday)/, '$1').replace(/j\d+/, '#')
    this.calls.push(path)
    const disturbed = this.disturb(path, this.calls.filter((c) => c === path).length)
    if (disturbed === 'before') throw new TypeError('Failed to fetch')
    if (disturbed instanceof Response) return disturbed
    const response = await this.answer(url, path, init)
    if (disturbed === 'after') throw new TypeError('Failed to fetch')
    return response
  }

  private async answer(url: string, path: string, init: RequestInit): Promise<Response> {
    if (init.method === 'POST') expect((init.headers as Record<string, string>)['X-CSRF-TOKEN']).toBe('tok')
    const job = this.jobs.find((j) => url.includes(j.id))
    if (path === 'baleday/session') return json({ token: 'tok' })
    if (path === 'imports') {
      const text = await ((init.body as FormData).get('file') as File).text()
      const twin = this.jobs.filter((j) => j.text === text).at(-1)
      const created = { id: `j${this.jobs.length + 1}`, text, status: 0, version: 1, shipment: null }
      this.jobs.push(created)
      return json({ id: created.id, sheets: ['عدل‌بندی'], duplicateOf: twin ? { id: twin.id } : null })
    }
    if (!job) return json({ message: 'یافت نشد' }, 404)
    if (path === 'baleday/imports/#') {
      return json({ status: job.status, shipmentId: job.shipment && `s${job.shipment}`, shipmentNumber: job.shipment })
    }
    if (path.endsWith('/preview')) {
      const taken = this.jobs.some((j) => j !== job && j.status === 2)
      const errors = taken ? [{ serial: '3778', code: 'E_SERIAL_EXISTS', message: 'این شماره از قبل در انبار هست.' }] : this.errors
      job.status = 1
      job.version++
      return json({
        counts: { lines: 2 - this.missingLines, pieces: 11 - this.missingLines, errors: errors.length },
        rows: errors.map((e) => ({ values: { serial: e.serial }, issues: [{ ...e, severity: 'error' }, { code: 'W_MISSING_FIELD', severity: 'warning', message: '' }] })),
        version: job.version,
      })
    }
    if (job.status !== 1 || (JSON.parse(init.body as string) as { version: number }).version !== job.version) {
      return json({ message: 'این ورود تغییر کرده یا قبلاً ثبت شده است؛ دوباره بازبینی کنید.' }, 409)
    }
    job.status = 2
    job.shipment = ++this.shipments + 7
    return json({ shipmentId: `s${job.shipment}`, shipmentNumber: job.shipment })
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

let system: FakeSystem
let doc: BaleDoc

function add(d: BaleDoc, serial: string, qty = 1): BaleDoc {
  const r = addRows(d, { serial, qty, lengthCm: 208, widthCm: 210, spec: emptySpec() })
  if (!r.ok) throw new Error(r.problem.message)
  return r.value.doc
}

async function finish<T>(task: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync()
  return task
}

beforeEach(() => {
  vi.useFakeTimers()
  system = new FakeSystem()
  doc = add(add(newDoc('2026-09-06'), '3778'), '3985 - 4003', 10)
  const notes = new Map<string, string>()
  vi.stubGlobal('fetch', system.fetch)
  vi.stubGlobal('localStorage', { getItem: (k: string) => notes.get(k) ?? null, setItem: (k: string, v: string) => notes.set(k, v) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const sent = { ok: true, shipmentNumber: 8, shipmentUrl: '/Shipments/s8' }

describe('آمادگی ارسال', () => {
  it.each([[200, 'ready'], [401, 'signed-out'], [403, 'forbidden'], [502, 'offline']])('%i → %s', async (status, expected) => {
    system.disturb = () => (status === 200 ? null : json({ message: 'x' }, status))
    expect(await checkSend()).toBe(expected)
  })
  it('بی‌شبکه یا پشت صفحهٔ ورود وای‌فای «وصل نیست»', async () => {
    system.disturb = () => 'before'
    expect(await checkSend()).toBe('offline')
    system.disturb = () => new Response('<html>')
    expect(await checkSend()).toBe('offline')
  })
})

describe('ارسال', () => {
  it('بارگذاری، بازبینی، ثبت؛ و ارسال دوبارهٔ همان دفتر همان محموله است', async () => {
    expect(await finish(sendToSystem(doc))).toEqual(sent)
    expect(system.calls).toEqual(['baleday/session', 'imports', 'imports/#/preview', 'imports/#/commit'])
    expect(await finish(sendToSystem({ ...doc, updatedAt: 'later' }))).toEqual(sent)
    expect(system.jobs).toHaveLength(1)
  })

  it('دو بار زدن دکمه یک ارسال است', async () => {
    const [a, b] = await finish(Promise.all([sendToSystem(doc), sendToSystem(doc)]))
    expect([a, b]).toEqual([sent, sent])
    expect(system.jobs).toHaveLength(1)
  })

  it('جواب ثبت نرسید ولی ثبت شده بود: همان محموله، نه دومی', async () => {
    system.disturb = (path) => (path.endsWith('/commit') ? 'after' : null)
    expect(await finish(sendToSystem(doc))).toEqual(sent)
    expect(system.shipments).toBe(1)
  })

  it('درخواست ثبت اصلاً نرسید: با همان نسخه تکرار می‌شود', async () => {
    system.disturb = (path, n) => (path.endsWith('/commit') && n < 3 ? 'before' : null)
    expect(await finish(sendToSystem(doc))).toEqual(sent)
    expect(system.shipments).toBe(1)
  })

  it('اینترنت بعد از ثبت کاملاً رفت: نتیجه نامعلوم گفته می‌شود و ارسال بعدی همان محموله را پیدا می‌کند', async () => {
    let down = false
    system.disturb = (path) => {
      if (down) return 'before'
      if (!path.endsWith('/commit')) return null
      down = true
      return 'after'
    }
    const lost = await finish(sendToSystem(doc))
    expect(lost).toMatchObject({ ok: false, importUrl: null })
    expect((lost as { message: string }).message).toContain('معلوم نیست')
    system.disturb = () => null
    expect(await finish(sendToSystem(doc))).toEqual(sent)
    expect(system.shipments).toBe(1)
  })

  it('از مرورگر دیگر هم همان فایل محمولهٔ دوم نمی‌سازد', async () => {
    await finish(sendToSystem(doc))
    vi.stubGlobal('localStorage', undefined)
    expect(await finish(sendToSystem(doc))).toEqual(sent)
    expect(system.shipments).toBe(1)
  })

  it('دفتری که بعد از ارسال عوض شده دوباره فرستاده نمی‌شود و می‌گوید چه کنید', async () => {
    await finish(sendToSystem(doc))
    const result = await finish(sendToSystem(add(doc, '5000')))
    expect(result).toMatchObject({ ok: false, importUrl: '/Import?id=j1' })
    expect((result as { message: string }).message).toContain('محمولهٔ ۸')
    expect(system.jobs).toHaveLength(1)
  })

  it('ورودی که در سامانه برگردانده شده دوباره فرستاده می‌شود', async () => {
    await finish(sendToSystem(doc))
    Object.assign(system.jobs[0], { status: 3, shipment: null })
    expect(await finish(sendToSystem(doc))).toMatchObject({ ok: true, shipmentNumber: 9 })
  })

  it('ردیف خطادار ثبت نمی‌شود؛ شماره‌ها و نشانی بازبینی گفته می‌شوند', async () => {
    const exists = { code: 'E_SERIAL_EXISTS', message: 'این شماره از قبل در انبار هست.' }
    system.errors = [...['3778', '3779', '3780', '3781'].map((serial) => ({ serial, ...exists })), { serial: 'x', code: 'E_DIM', message: 'طول و عرض را وارد کنید.' }]
    const result = await finish(sendToSystem(doc))
    expect(result).toMatchObject({ ok: false, importUrl: '/Import?id=j1' })
    const { message } = result as { message: string }
    expect(message).toContain('چیزی ثبت نشد؛ ۵ ردیف')
    expect(message).toContain('۳۷۷۸، ۳۷۷۹، ۳۷۸۰ و ۱ شمارهٔ دیگر: از قبل در سامانه هست')
    expect(message).toContain('x: طول و عرض را وارد کنید.')
    expect(system.shipments).toBe(0)
  })

  it('اگر سامانه ردیفی را نخوانده باشد ثبت نمی‌شود', async () => {
    system.missingLines = 1
    expect(await finish(sendToSystem(doc))).toMatchObject({ ok: false, importUrl: '/Import?id=j1' })
    expect(system.shipments).toBe(0)
  })

  it.each([
    ['baleday/session', 401, 'وارد سامانه شوید'],
    ['baleday/session', 403, 'بازرگان'],
    ['imports', 429, 'نیم دقیقه'],
    ['imports/#/commit', 429, 'نیم دقیقه'],
    ['imports', 400, 'حجم فایل'],
    ['imports', 500, 'چیزی ثبت نشد'],
  ])('%s با %i → «%s»', async (path, status, text) => {
    system.disturb = (p) => (p === path ? json({ message: 'حجم فایل زیاد است' }, status) : null)
    const result = await finish(sendToSystem(doc))
    expect(result.ok).toBe(false)
    expect((result as { message: string }).message).toContain(text)
    expect(system.shipments).toBe(0)
  })

  it('دفتر خالی فرستاده نمی‌شود', async () => {
    expect(await finish(sendToSystem(newDoc('2026-09-06')))).toMatchObject({ ok: false })
    expect(system.calls).toEqual([])
  })
})
