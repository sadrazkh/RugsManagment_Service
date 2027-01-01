import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newDoc, serializeDoc, type BaleDoc } from '../model'
import { openSession } from '../session'
import { createDesktopStore, isDesktop } from './desktop'

interface Sent {
  id: string
  op: string
  args: Record<string, string>
}

let sent: Sent[]
let listener: (event: { data: unknown }) => void
const reply = (data: unknown) => listener({ data })
const ok = (index: number, result: unknown = null) => reply({ id: sent[index].id, ok: true, result })
const pending = () => (globalThis as unknown as { __baledayPending: () => number }).__baledayPending()

const doc = (title: string, updatedAt: string): BaleDoc => ({ ...newDoc('2026-12-30', title), updatedAt })

beforeEach(() => {
  sent = []
  vi.stubGlobal('location', { hostname: 'baleday.invalid' })
  vi.stubGlobal('chrome', {
    webview: {
      postMessage: (message: Sent) => sent.push(structuredClone(message)),
      addEventListener: (_: string, fn: typeof listener) => (listener = fn),
    },
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('isDesktop', () => {
  it('فقط با پل و نشانی خود برنامه', () => {
    expect(isDesktop()).toBe(true)
    vi.stubGlobal('location', { hostname: 'rugs.example.com' })
    expect(isDesktop()).toBe(false)
    vi.stubGlobal('location', { hostname: 'baleday.invalid' })
    vi.stubGlobal('chrome', {})
    expect(isDesktop()).toBe(false)
  })
})

describe('createDesktopStore', () => {
  it('save تا رسیدن پاسخ ویندوز تمام نمی‌شود', async () => {
    const store = createDesktopStore()
    const d = doc('الف', '2026-12-30T10:00:00.000Z')
    let done = false
    const saving = store.save(d).then(() => (done = true))
    expect(sent[0]).toMatchObject({ op: 'save', args: { docId: d.id, text: serializeDoc(d) } })
    await Promise.resolve()
    expect(done).toBe(false)
    expect(pending()).toBe(1)
    ok(0)
    await saving
    expect(pending()).toBe(0)
  })

  it('پاسخ‌های جابه‌جا به صاحب خودشان می‌رسند و پاسخ ناشناس نادیده گرفته می‌شود', async () => {
    const store = createDesktopStore()
    const a = doc('الف', '2026-12-30T10:00:00.000Z')
    const b = doc('ب', '2026-12-30T11:00:00.000Z')
    const loads = Promise.all([store.load(a.id), store.load(b.id)])
    for (const junk of [null, 'x', 5, {}, { id: 7 }, { id: 'unknown', ok: true }]) reply(junk)
    ok(1, serializeDoc(b))
    ok(0, serializeDoc(a))
    expect((await loads).map((d) => d?.title)).toEqual(['الف', 'ب'])
  })

  it('خطای ویندوز با همان متن فارسی reject می‌شود', async () => {
    const store = createDesktopStore()
    const saving = store.save(doc('الف', '2026-12-30T10:00:00.000Z'))
    reply({ id: sent[0].id, ok: false, error: 'جای خالی دیسک تمام شده است.' })
    await expect(saving).rejects.toThrow('جای خالی دیسک تمام شده است.')
    const removing = store.remove('x')
    reply({ id: sent[1].id })
    await expect(removing).rejects.toThrow('برنامهٔ ویندوز کار را انجام نداد.')
  })

  it('پاسخ گم‌شده بعد از مهلت خطا می‌شود و پاسخ دیررس کاری نمی‌کند', async () => {
    vi.useFakeTimers()
    const store = createDesktopStore()
    const failed = expect(store.save(doc('الف', '2026-12-30T10:00:00.000Z'))).rejects.toThrow('برنامهٔ ویندوز پاسخ نداد.')
    await vi.advanceTimersByTimeAsync(30_000)
    await failed
    expect(pending()).toBe(0)
    ok(0)
  })

  it('پیامی که فرستاده نشد همان لحظه خطاست', async () => {
    vi.stubGlobal('chrome', {
      webview: {
        postMessage: () => {
          throw new Error('closed')
        },
        addEventListener: () => undefined,
      },
    })
    await expect(createDesktopStore().load('x')).rejects.toThrow('پیام به برنامهٔ ویندوز نرسید.')
    expect(pending()).toBe(0)
  })

  it('فهرست: تازه‌ترین اول، و هر دفتر ناخوانا نام برده می‌شود', async () => {
    const store = createDesktopStore()
    const listing = store.list()
    const newer = '{"app":"rugs-baleday","schema":99,"doc":{"id":"newer"}}'
    ok(0, { texts: [serializeDoc(doc('قدیم', '2026-12-29T10:00:00.000Z')), newer, 3, serializeDoc(doc('تازه', '2026-12-30T10:00:00.000Z'))], unreadable: ['locked'] })
    const list = await listing
    expect(list.map((d) => d.title)).toEqual(['تازه', 'قدیم'])
    expect(list[0]).toMatchObject({ bales: expect.any(Number), pieces: 0 })
    expect(store.unreadable?.()).toEqual(['locked', 'newer', '?'])

    const again = store.list()
    ok(1, { texts: [], unreadable: [] })
    await again
    expect(store.unreadable?.()).toEqual([])

    // پاسخی که نمی‌گوید چه چیزی خوانده نشد «فهرست کامل» حساب نمی‌شود
    const vague = store.list()
    ok(2, { texts: [] })
    await expect(vague).rejects.toThrow('فهرست دفترها خوانده نشد.')
  })

  it('عکس: ذخیره، خواندن، نبودن و خروجی پوشه‌ای', async () => {
    const photos = createDesktopStore().photos!
    const bytes = Uint8Array.from({ length: 40_000 }, (_, i) => (i * 7) % 256)
    const saving = photos.save('d1', 'p1', new Blob([bytes]))
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ op: 'photoSave', args: { docId: 'd1', photoId: 'p1' } })
    ok(0)
    await saving

    const loading = photos.load('d1', 'p1')
    ok(1, sent[0].args.base64)
    const blob = await loading
    expect(blob?.type).toBe('image/jpeg')
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes)
    const missing = photos.load('d1', 'p2')
    ok(2, null)
    expect(await missing).toBeNull()

    const exporting = photos.exportAll('d1', 'عکس‌ها', [{ photoId: 'p1', fileName: 'عدل 1 - 1.jpg' }])
    expect(sent[3].args.files).toEqual([{ photoId: 'p1', fileName: 'عدل 1 - 1.jpg' }])
    ok(3, { path: 'C:\\Desktop\\عکس‌ها', missing: 0 })
    expect(await exporting).toEqual({ path: 'C:\\Desktop\\عکس‌ها', missing: 0 })
  })

  it('load: نبودن null است ولی ناخوانا بودن خطا', async () => {
    const store = createDesktopStore()
    const missing = store.load('a')
    ok(0, null)
    expect(await missing).toBeNull()
    const unreadable = store.load('b')
    ok(1, '{"app":"rugs-baleday","schema":99,"doc":{"id":"b"}}')
    await expect(unreadable).rejects.toThrow('نسخهٔ دیگری')
  })

  it('خروجی بزرگ‌تر از یک تکه سالم به base64 می‌رود و مسیر برمی‌گردد', async () => {
    const store = createDesktopStore()
    const bytes = Uint8Array.from({ length: 70_001 }, (_, i) => i % 256)
    const exporting = store.exportFile('عدل‌ها.xlsx', bytes, 'application/octet-stream')
    expect(sent[0].args.fileName).toBe('عدل‌ها.xlsx')
    expect(Uint8Array.from(atob(sent[0].args.base64), (c) => c.charCodeAt(0))).toEqual(bytes)
    ok(0, 'C:\\Desktop\\عدل‌ها.xlsx')
    expect(await exporting).toBe('C:\\Desktop\\عدل‌ها.xlsx')
  })

  it('با نشست: تغییرِ وسط ذخیره همان لحظهٔ پاسخ فرستاده می‌شود، پس «صفر» یعنی واقعاً همه‌چیز نشسته', async () => {
    const session = openSession(createDesktopStore(), doc('صفر', '2026-12-30T10:00:00.000Z'))
    session.commit({ ...session.doc.value, title: 'یک' }, 'یک')
    session.commit({ ...session.doc.value, title: 'دو' }, 'دو')
    expect(sent).toHaveLength(1)
    ok(0)
    // فقط ریزکارها (microtask)، همان چیزی که پیش از اسکریپت بعدی ویندوز تمام شده است
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(pending()).toBe(1)
    expect(JSON.parse(sent[1].args.text).doc.title).toBe('دو')
    ok(1)
    await session.flush()
    expect(pending()).toBe(0)
    expect(session.saveState.value).toBe('saved')
  })
})
