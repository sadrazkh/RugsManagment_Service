import { afterEach, describe, expect, it, vi } from 'vitest'
import { addRows, emptySpec, newDoc, serializeDoc, type BaleDoc } from '../model'
import type { BaleDayStore } from '../store'
import { changedSinceExport, contentMark, rememberExport } from './exportMark'
import { keyIntent } from './keys'
import { missingSpecs, heavyBales } from './checks'
import { summaryOf, useNotebooks } from './useNotebooks'

const filled = (date = '2026-09-06', title = ''): BaleDoc => {
  const r = addRows(newDoc(date, title), { serial: '1', qty: 1, lengthCm: 400, widthCm: 400, spec: { ...emptySpec(), bgColor: 'لاکی' } })
  if (!r.ok) throw new Error()
  return r.value.doc
}

function memory(docs: BaleDoc[] = []) {
  const map = new Map(docs.map((d) => [d.id, d]))
  const store = {
    kind: 'browser' as const,
    list: vi.fn(async () => [...map.values()].map(summaryOf).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))),
    load: vi.fn(async (id: string) => map.get(id) ?? null),
    save: vi.fn(async (d: BaleDoc) => void map.set(d.id, d)),
    remove: vi.fn(async (id: string) => void map.delete(id)),
    exportFile: vi.fn(async () => null),
  } satisfies BaleDayStore
  return { map, store }
}

describe('دفترها', () => {
  it('بی هیچ دفتری، دفتر امروز را بی سؤال می‌سازد و همان لحظه می‌نویسد', async () => {
    const { store, map } = memory()
    const n = useNotebooks(store, () => '2026-09-06')
    await n.start()
    expect(n.phase.value).toBe('ready')
    expect(n.session.value!.doc.value.date).toBe('2026-09-06')
    await n.session.value!.flush()
    expect(map.size).toBe(1)
  })

  it('آخرین دفتر باز می‌شود؛ خواندنِ ناموفق چیزی نمی‌نویسد', async () => {
    const old = { ...filled(), updatedAt: '2026-01-01' }
    const last = { ...filled(), updatedAt: '2026-02-01' }
    const { store } = memory([old, last])
    const n = useNotebooks(store)
    await n.start()
    expect(n.session.value!.doc.value.id).toBe(last.id)

    const broken = memory([old])
    broken.store.load.mockRejectedValue(new Error('disk'))
    const b = useNotebooks(broken.store)
    await b.start()
    expect(b.phase.value).toBe('failed')
    broken.store.list.mockRejectedValue(new Error('disk'))
    await b.start()
    expect(b.phase.value).toBe('failed')
    expect(broken.store.save).not.toHaveBeenCalled()
  })

  it('اگر دفتری خوانده نشده، نه دفتر خالی باز می‌شود نه دفتر قدیمی‌تر، مگر خودش بخواهد', async () => {
    for (const docs of [[], [filled()]]) {
      const { store, map } = memory(docs)
      let bad: string[] = ['locked']
      const n = useNotebooks({ ...store, unreadable: () => bad }, () => '2026-09-06')
      await n.start()
      expect(n.phase.value).toBe('failed')
      expect(n.failure.value).toContain('چیزی پاک نشده')
      expect(store.save).not.toHaveBeenCalled()
      expect(n.list.value).toHaveLength(docs.length)

      expect(await n.importText(serializeDoc(filled()))).toMatchObject({ kind: 'failed' })
      expect(store.save).not.toHaveBeenCalled()

      expect(await n.create()).toBeNull()
      expect(n.phase.value).toBe('ready')
      await n.session.value!.flush()
      expect(map.size).toBe(docs.length + 1)

      bad = []
      await n.start()
      expect(n.phase.value).toBe('ready')
    }
  })

  it('پشتیبانِ عین همین دفتر سؤال و نسخهٔ اضافه ندارد؛ فقط بازش می‌کند', async () => {
    const mine = { ...filled(), updatedAt: '2026-02-01' }
    const other = { ...filled(), updatedAt: '2026-03-01' }
    const { store, map } = memory([mine, other])
    const n = useNotebooks(store)
    await n.start()
    expect(await n.importText(serializeDoc({ ...mine, updatedAt: '2026-01-01', exportedAt: '2026-01-01' }))).toEqual({ kind: 'done' })
    expect(n.session.value!.doc.value.id).toBe(mine.id)
    expect(map.size).toBe(2)
  })

  it('دفتر ذخیره‌نشده رها نمی‌شود', async () => {
    const a = filled()
    const { store } = memory([a])
    const n = useNotebooks(store)
    await n.start()
    store.save.mockRejectedValue(new Error('disk'))
    n.session.value!.commit({ ...a, title: 'x' }, 'x')
    expect(await n.create()).toContain('ذخیره نشده')
    expect(n.session.value!.doc.value.id).toBe(a.id)
    n.session.value!.dispose()
  })

  it('پشتیبانِ دفتری که روی دستگاه هست می‌پرسد و بی‌جواب چیزی عوض نمی‌کند', async () => {
    const mine = filled()
    const { store, map } = memory([mine])
    const n = useNotebooks(store)
    await n.start()
    const file = { ...mine, title: 'قدیمی' }
    const step = await n.importText(serializeDoc(file))
    expect(step.kind).toBe('conflict')
    expect(map.get(mine.id)!.title).toBe('')
    await n.importBeside(file)
    expect(map.size).toBe(2)
    await n.importOver(file)
    expect(map.get(mine.id)!.title).toBe('قدیمی')
    expect(n.session.value!.doc.value.title).toBe('قدیمی')
    expect((await n.importText('{}')).kind).toBe('failed')
  })

  it('حذف دفتر باز، سراغ بعدی می‌رود', async () => {
    const a = { ...filled(), updatedAt: '2026-01-01' }
    const b = { ...filled(), updatedAt: '2026-02-01' }
    const { store, map } = memory([a, b])
    const n = useNotebooks(store)
    await n.start()
    await n.remove(b.id)
    expect([...map.keys()]).toEqual([a.id])
    expect(n.session.value!.doc.value.id).toBe(a.id)
  })
})

describe('یادآوری‌ها و خروجی', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('مشخصهٔ خالی و عدل سنگین', () => {
    const doc = filled()
    expect(missingSpecs(doc).map((m) => m.field)).toEqual(['borderColor', 'pattern', 'origin', 'material'])
    expect(heavyBales(doc)).toHaveLength(1)
  })

  it('تغییر بعد از خروجی از محتواست نه از ساعت', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) })
    const doc = { ...filled(), exportedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' }
    expect(changedSinceExport(doc)).toBe(true)
    rememberExport(doc)
    expect(changedSinceExport({ ...doc, updatedAt: '2026-01-03T00:00:00Z', currentBaleId: 'x' })).toBe(false)
    expect(changedSinceExport({ ...doc, title: 'y' })).toBe(true)
    expect(contentMark({ ...doc, targetM2: 20 })).toBe(contentMark(doc))
  })
})

describe('صفحه‌کلید واقعی', () => {
  const key = (k: Partial<KeyboardEvent>) => keyIntent({ key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...k })

  it('رقم فارسی، و Ctrl+Z با چیدمان فارسی', () => {
    expect(key({ key: '۷' })).toEqual({ do: 'type', text: '7' })
    expect(key({ key: 'ظ', code: 'KeyZ', ctrlKey: true })).toEqual({ do: 'undo' })
    expect(key({ key: 'غ', code: 'KeyY', ctrlKey: true })).toEqual({ do: 'redo' })
    expect(key({ key: 'Enter' })).toEqual({ do: 'next' })
    expect(key({ key: 'Enter', repeat: true })).toBeNull()
    expect(key({ key: 'F5' })).toBeNull()
  })
})
