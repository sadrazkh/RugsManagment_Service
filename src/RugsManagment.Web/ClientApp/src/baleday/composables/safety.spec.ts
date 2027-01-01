import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { addRows, allRows, emptySpec, newDoc, removeRows, type BaleDoc } from '../model'
import type { BaleDayStore } from '../store'
import { draftSlot, readPendings, writePending } from './local'
import { useEntry } from './useEntry'
import { summaryOf, useNotebooks } from './useNotebooks'

const withRow = (doc: BaleDoc, serial: string): BaleDoc => {
  const r = addRows(doc, { serial, qty: 1, lengthCm: 208, widthCm: 210, spec: emptySpec() })
  if (!r.ok) throw new Error(r.problem.message)
  return r.value.doc
}
const serials = (doc: BaleDoc) => allRows(doc).map((r) => r.serial)

let disk: Map<string, string>
beforeEach(() => {
  vi.useFakeTimers()
  disk = new Map()
  vi.stubGlobal('localStorage', {
    get length() { return disk.size },
    key: (i: number) => [...disk.keys()][i] ?? null,
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, v),
    removeItem: (k: string) => void disk.delete(k),
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('فرش نیمه‌کاره بعد از بسته شدن ناگهانی', () => {
  /** باز کردن دوبارهٔ همان دفتر: نمونهٔ تازه، بی هیچ خداحافظی از قبلی */
  const open = (doc: BaleDoc) => {
    const ref = shallowRef(doc)
    return { ref, entry: useEntry({ doc: ref, commit: (n) => (ref.value = n), drafts: draftSlot(doc.id), now: () => 0 }) }
  }
  const type = (entry: ReturnType<typeof useEntry>, text: string) => [...text].forEach((c) => (c === '⏎' ? entry.next() : entry.type(c)))

  it('همهٔ خانه‌ها و مشخصات سر جایشان برمی‌گردند و خودشان ثبت نمی‌شوند', () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const a = open(doc)
    a.entry.focus('serial')
    type(a.entry, '3778⏎208⏎21')
    a.entry.setQty(24)
    a.entry.setMode('separate')
    a.entry.setSpec('bgColor', 'لاکی')

    a.entry.focus('prevNo')
    type(a.entry, '77/2')
    a.entry.active.value = 'width'
    a.entry.fresh.value = false

    const b = open(doc)
    expect(b.entry.restored).toBe(true)
    expect(b.entry.draft.value.prevNo).toBe('77/2')
    expect(b.entry.draft.value).toMatchObject({ serial: '3778', length: '208', width: '21', qty: '24', mode: 'separate' })
    expect(b.entry.draft.value.spec).toMatchObject({ bgColor: 'لاکی', borderColor: 'لاکی' })
    expect(b.entry.active.value).toBe('width')
    expect(b.entry.pending.value).toBe(true)
    expect(serials(b.ref.value)).toEqual(['1'])
    type(b.entry, '0')
    expect(b.entry.draft.value.width).toBe('210')
  })

  it('ویرایش نیمه‌کاره با همان ردیف برمی‌گردد و زیرش فرش نیمه‌کارهٔ قبلی هم هست', () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const id = allRows(doc)[0].id
    const a = open(doc)
    type(a.entry, '300')
    a.entry.startEdit(id)
    type(a.entry, '209')

    const b = open(doc)
    expect(b.entry.editingId.value).toBe(id)
    expect(b.entry.draft.value.length).toBe('209')
    b.entry.cancelEdit()
    expect(b.entry.draft.value.length).toBe('300')

    // ردیف دیگر نیست: ویرایش می‌رود، فرش نیمه‌کاره می‌ماند
    b.entry.startEdit(id)
    const c = open(removeRows(doc, [id]))
    expect(c.entry.editingId.value).toBeNull()
    expect(c.entry.draft.value.length).toBe('300')
  })

  it('بعد از ثبت چیزی نمی‌ماند؛ یادداشت خراب نادیده گرفته می‌شود', () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const a = open(doc)
    type(a.entry, '208⏎210⏎')
    expect(serials(a.ref.value)).toEqual(['1', '2'])
    expect(disk.size).toBe(0)
    for (const junk of ['{', 'null', '{"draft":{"length":5},"active":"length"}', '{"draft":null}']) {
      draftSlot(doc.id).write(junk)
      expect(open(doc).entry.restored).toBe(false)
    }
  })

  it('بی دسترسی به localStorage هم کار می‌کند', () => {
    vi.stubGlobal('localStorage', { get length() { throw new Error('x') }, getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } })
    const a = open(withRow(newDoc('2026-09-06'), '1'))
    type(a.entry, '208⏎210⏎')
    expect(serials(a.ref.value)).toEqual(['1', '2'])
  })
})

describe('وقتی انبار نمی‌نویسد', () => {
  function memory(docs: BaleDoc[]) {
    const map = new Map(docs.map((d) => [d.id, d]))
    const save = vi.fn(async (d: BaleDoc) => void map.set(d.id, d))
    const store: BaleDayStore = {
      kind: 'browser',
      list: async () => [...map.values()].map(summaryOf).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      load: async (id) => map.get(id) ?? null,
      save,
      remove: async (id) => void map.delete(id),
      exportFile: async () => null,
    }
    return { map, save, store }
  }
  const fail = async () => { throw new Error('حافظه پر است.') }

  it('خطا می‌ماند و دلیلش گفته می‌شود تا خودش درست شود', async () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const { map, save, store } = memory([doc])
    const n = useNotebooks(store)
    await n.start()
    const s = n.session.value!
    save.mockImplementation(fail)
    s.commit(withRow(s.doc.value, '2'), 'ثبت ۲')
    await vi.advanceTimersByTimeAsync(7000)
    expect(s.saveState.value).toBe('error')
    expect(n.saveProblem.value).toBe('حافظه پر است.')
    expect(readPendings()).toHaveLength(1)

    save.mockImplementation(async (d) => void map.set(d.id, d))
    await vi.advanceTimersByTimeAsync(3000)
    expect(s.saveState.value).toBe('saved')
    expect(n.saveProblem.value).toBe('')
    expect(serials(map.get(doc.id)!)).toEqual(['1', '2'])
    expect(readPendings()).toHaveLength(0)
  })

  it('برنامه در همان حال بسته شد: بار بعد همه‌چیز برمی‌گردد و نوشته می‌شود', async () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const first = memory([doc])
    const a = useNotebooks(first.store)
    await a.start()
    first.save.mockImplementation(fail)
    a.session.value!.commit(withRow(a.session.value!.doc.value, '2'), 'ثبت ۲')
    await vi.advanceTimersByTimeAsync(0)
    a.session.value!.dispose()

    const again = memory([doc])
    const b = useNotebooks(again.store)
    await b.start()
    expect(serials(b.session.value!.doc.value)).toEqual(['1', '2'])
    expect(serials(again.map.get(doc.id)!)).toEqual(['1', '2'])
    expect(b.recovered.value).not.toBe('')
    expect(readPendings()).toHaveLength(0)
  })

  it('اگر هنوز هم ننویسد، دفتر با فرش‌ها باز می‌شود و خطا روی صفحه می‌ماند', async () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const first = memory([doc])
    const a = useNotebooks(first.store)
    await a.start()
    first.save.mockImplementation(fail)
    a.session.value!.commit(withRow(a.session.value!.doc.value, '2'), 'ثبت ۲')
    await vi.advanceTimersByTimeAsync(0)
    a.session.value!.dispose()

    const b = useNotebooks(first.store)
    await b.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(serials(b.session.value!.doc.value)).toEqual(['1', '2'])
    expect(b.session.value!.saveState.value).toBe('error')
    expect(readPendings()).toHaveLength(1)
    b.session.value!.dispose()
  })

  it('اولین دفترِ هرگز نوشته‌نشده هم برمی‌گردد', async () => {
    const first = memory([])
    first.save.mockImplementation(fail)
    const a = useNotebooks(first.store)
    await a.start()
    a.session.value!.commit(withRow(a.session.value!.doc.value, '1'), 'ثبت ۱')
    await vi.advanceTimersByTimeAsync(0)
    a.session.value!.dispose()

    const b = useNotebooks(memory([]).store)
    await b.start()
    expect(serials(b.session.value!.doc.value)).toEqual(['1'])
  })

  it('دفتری که جای دیگر جلو رفته رونویسی نمی‌شود؛ هر دو می‌مانند', async () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const first = memory([doc])
    const a = useNotebooks(first.store)
    await a.start()
    first.save.mockImplementation(fail)
    a.session.value!.commit(withRow(a.session.value!.doc.value, '2'), 'ثبت ۲')
    await vi.advanceTimersByTimeAsync(0)
    a.session.value!.dispose()

    const elsewhere = { ...withRow(doc, '77'), updatedAt: '2030-01-01T00:00:00.000Z' }
    const again = memory([elsewhere])
    await useNotebooks(again.store).start()
    expect([...again.map.values()].map(serials)).toEqual([['1', '77'], ['1', '2']])
  })

  describe('یادداشتی که از انبار عقب‌تر است (خود مرورگر افتاده و آخرین نوشته‌هایش نرسیده) نسخهٔ اضافه نمی‌سازد', () => {
    /** یادداشتِ نسخهٔ قدیمی با انباری که جلوتر رفته */
    async function reopen(note: BaleDoc, inStore: BaleDoc) {
      writePending(note, [note.updatedAt])
      const { map, store } = memory([inStore])
      const n = useNotebooks(store)
      await n.start()
      return { map, n }
    }
    const base = { ...withRow(newDoc('2026-09-06'), '1'), updatedAt: '2026-09-06T08:00:00.000Z' }
    const later = '2026-09-06T08:00:05.000Z'

    it('همان محتوا', async () => {
      const { map, n } = await reopen(base, { ...base, updatedAt: later })
      expect(map.size).toBe(1)
      expect(n.recovered.value).toBe('')
      expect(readPendings()).toHaveLength(0)
    })

    it('محتوای قدیمی‌تر، حتی وقتی بعدش ردیفی حذف یا اضافه شده', async () => {
      const two = { ...withRow(base, '2'), updatedAt: later }
      expect((await reopen(base, two)).map.size).toBe(1)
      const without = { ...removeRows(base, [allRows(base)[0].id]), updatedAt: later }
      const { map } = await reopen(base, without)
      expect([...map.values()].map(serials)).toEqual([[]])
    })
  })

  it('اگر وسط بازیابی هم بسته شود، نسخهٔ جدا دو بار ساخته نمی‌شود', async () => {
    const doc = { ...withRow(newDoc('2026-09-06'), '1'), updatedAt: '2026-09-06T08:00:00.000Z' }
    const note = { ...withRow(doc, '2'), updatedAt: '2026-09-06T08:00:01.000Z' }
    const { map, store } = memory([{ ...withRow(doc, '77'), updatedAt: '2026-09-06T08:00:09.000Z' }])
    for (let i = 0; i < 2; i++) {
      writePending(note, [note.updatedAt], true)
      const n = useNotebooks(store)
      await n.start()
      n.session.value!.dispose()
    }
    expect([...map.values()].map(serials)).toEqual([['1', '77'], ['1', '2']])
  })

  it('دفتر حذف‌شده با یادداشت قدیمی زنده نمی‌شود', async () => {
    const doc = withRow(newDoc('2026-09-06'), '1')
    const { store, map } = memory([doc])
    const n = useNotebooks(store)
    await n.start()
    draftSlot(doc.id).write('{}')
    await n.remove(doc.id)
    expect(map.has(doc.id)).toBe(false)
    expect([...disk.keys()].some((k) => k.includes(doc.id))).toBe(false)
  })
})

describe('ساعت ویندوز عقب می‌رود', () => {
  it('آخرین فرش با بسته شدن ناگهانی هم برمی‌گردد', async () => {
    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'))
    const docs = new Map<string, BaleDoc>()
    let dead = false
    const store = {
      kind: 'desktop',
      list: async () => [...docs.values()].map(summaryOf),
      load: async (id) => docs.get(id) ?? null,
      save: (d) => (dead ? new Promise<void>(() => {}) : Promise.resolve(void docs.set(d.id, d))),
      remove: async (id) => void docs.delete(id),
      exportFile: async () => null,
    } satisfies BaleDayStore

    const before = useNotebooks(store)
    await before.start()
    const session = before.session.value!
    session.commit(withRow(session.doc.value, '1'), 'x')
    await session.flush()

    vi.setSystemTime(new Date('2027-01-01T09:50:00Z'))
    dead = true
    const last = session.doc.value.updatedAt
    session.commit(withRow(session.doc.value, '2'), 'x')
    expect(session.doc.value.updatedAt > last).toBe(true)

    dead = false
    const after = useNotebooks(store)
    await after.start()
    expect(serials(after.session.value!.doc.value)).toEqual(['1', '2'])
    expect(docs.size).toBe(1)
  })

  it('یادداشتی که مهر زمانش عقب است ولی نسخهٔ انبار را می‌شناسد، کهنه حساب نمی‌شود', async () => {
    const stored = { ...withRow(newDoc('2027-01-01'), '1'), updatedAt: '2027-01-01T10:00:00.000Z' }
    const docs = new Map([[stored.id, stored]])
    writePending({ ...withRow(stored, '2'), updatedAt: '2027-01-01T09:50:00.000Z' }, [stored.updatedAt])
    const n = useNotebooks({
      kind: 'desktop',
      list: async () => [...docs.values()].map(summaryOf),
      load: async (id) => docs.get(id) ?? null,
      save: async (d) => void docs.set(d.id, d),
      remove: async () => {},
      exportFile: async () => null,
    })
    await n.start()
    expect(serials(n.session.value!.doc.value)).toEqual(['1', '2'])
  })
})
