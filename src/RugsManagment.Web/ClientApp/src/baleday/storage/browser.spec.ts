import { describe, expect, it } from 'vitest'
import { addRows, emptySpec, newDoc, type BaleDoc } from '../model'
import { attachPhoto, photoFiles } from '../model'
import { createBrowserStore, type DocRecord, type RecordTable } from './browser'
import { createBrowserPhotos, type PhotoRecord, type PhotoTable } from './browserPhotos'

/** همان قرارداد IndexedDB در حافظه؛ رفتار خودِ IndexedDB در مرورگر واقعی دیده شده است. */
function memoryTable(): RecordTable & { records: Map<string, DocRecord> } {
  const records = new Map<string, DocRecord>()
  return {
    records,
    all: async () => [...records.values()],
    get: async (id) => records.get(id),
    update: async (id, change) => { records.set(id, structuredClone(change(records.get(id)))) },
  }
}

function memoryPhotos(): PhotoTable & { records: Map<string, PhotoRecord> } {
  const records = new Map<string, PhotoRecord>()
  return {
    records,
    get: async (id) => records.get(id),
    put: async (r) => { records.set(r.photoId, r) },
    idsOf: async (docId) => [...records.values()].filter((r) => r.docId === docId).map((r) => r.photoId),
    delete: async (ids) => { for (const id of ids) records.delete(id) },
  }
}

const jpeg = (...bytes: number[]) => new Blob([Uint8Array.of(0xff, 0xd8, 0xff, ...bytes)], { type: 'image/jpeg' })

const at = (doc: BaleDoc, updatedAt: string): BaleDoc => ({ ...doc, updatedAt })

function withRug(doc: BaleDoc, serial: string): BaleDoc {
  const r = addRows(doc, { serial, qty: 1, lengthCm: 208, widthCm: 210, spec: emptySpec() })
  if (!r.ok) throw new Error(r.problem.message)
  return r.value.doc
}

describe('ذخیرهٔ مرورگر', () => {
  it('ذخیره، فهرست از تازه به کهنه و باز کردن دوباره', async () => {
    const store = createBrowserStore(memoryTable())
    const a = at(withRug(newDoc('2026-09-06', 'الف'), '3778'), '2026-09-06T08:00:00.000Z')
    const b = at(newDoc('2026-09-07', 'ب'), '2026-09-07T08:00:00.000Z')
    await store.save(a)
    await store.save(b)
    expect((await store.list()).map((d) => d.title)).toEqual(['ب', 'الف'])
    expect((await store.list())[1]).toMatchObject({ id: a.id, date: '2026-09-06', bales: 1, pieces: 1 })
    expect(await createBrowserStore(memoryTable()).load(a.id)).toBeNull()
    expect(await store.load(a.id)).toEqual(a)
  })

  it('پنجرهٔ قدیمی روی نسخهٔ تازه نمی‌نویسد، حتی اگر ساعت ذخیره‌اش جلوتر باشد', async () => {
    const table = memoryTable()
    const first = createBrowserStore(table)
    const second = createBrowserStore(table)
    const doc = newDoc('2026-09-06')
    await first.save(doc)
    const opened = (await second.load(doc.id))!
    await second.save(at(withRug(opened, '3779'), '2026-09-06T09:00:00.000Z'))

    await expect(first.save(at(doc, '2026-09-06T10:00:00.000Z'))).rejects.toThrow('خروجی اکسل')
    expect((await second.load(doc.id))!.bales[0].rows).toHaveLength(1)

    // بعد از باز کردن نسخهٔ تازه، همان پنجره دوباره می‌نویسد
    const fresh = (await first.load(doc.id))!
    await first.save(withRug(fresh, '3780'))
    expect(table.records.get(doc.id)!.rev).toBe(3)
  })

  it('حذف از فهرست می‌برد ولی متن می‌ماند؛ پنجرهٔ دیگر زنده‌اش نمی‌کند و پشتیبان می‌کند', async () => {
    const table = memoryTable()
    const store = createBrowserStore(table)
    const other = createBrowserStore(table)
    const doc = newDoc('2026-09-06')
    await store.save(doc)
    await other.load(doc.id)
    await store.remove(doc.id)
    expect(await store.list()).toEqual([])
    expect(await store.load(doc.id)).toBeNull()
    expect(table.records.get(doc.id)!.text).toContain(doc.id)
    await expect(other.save(doc)).rejects.toThrow('حذف شده')
    await createBrowserStore(table).save(doc)
    expect(await store.list()).toHaveLength(1)
  })

  it('فایل پشتیبانِ کهنه روی دفتر تازه‌تر نمی‌نشیند، تازه‌تر می‌نشیند', async () => {
    const table = memoryTable()
    const doc = newDoc('2026-09-06')
    await createBrowserStore(table).save(at(doc, '2026-09-06T09:00:00.000Z'))
    await expect(createBrowserStore(table).save(at(doc, '2026-09-06T08:00:00.000Z'))).rejects.toThrow('نسخهٔ تازه‌تری')
    await createBrowserStore(table).save(at(doc, '2026-09-06T10:00:00.000Z'))
    expect(table.records.get(doc.id)!.rev).toBe(2)
  })

  it('رکورد خراب باز نمی‌شود و خطای نوشتن به صفحه می‌رسد', async () => {
    const table = memoryTable()
    const store = createBrowserStore(table)
    const doc = newDoc('2026-09-06')
    await store.save(doc)
    table.records.get(doc.id)!.text = '{"app":"rugs-baleday"'
    await expect(store.load(doc.id)).rejects.toThrow('باز نمی‌شود')
    table.update = () => Promise.reject(new Error('دیسک پر'))
    await expect(store.save(doc)).rejects.toThrow('دیسک پر')
  })

  it('دفتر ناخوانا از فهرست کنار می‌رود ولی گفته می‌شود که هست؛ دفتر حذف‌شده نه', async () => {
    const table = memoryTable()
    const store = createBrowserStore(table)
    const [good, broken, gone] = [newDoc('2026-09-06'), newDoc('2026-09-07'), newDoc('2026-09-08')]
    for (const doc of [good, broken, gone]) await store.save(doc)
    await store.remove(gone.id)
    table.records.get(broken.id)!.text = '{"app":"rugs-baleday","schema":99}'
    table.records.get(gone.id)!.text = ''
    expect((await store.list()).map((d) => d.id)).toEqual([good.id])
    expect(store.unreadable!()).toEqual([broken.id])
    table.records.get(broken.id)!.text = table.records.get(good.id)!.text
    await store.list()
    expect(store.unreadable!()).toEqual([])
  })
})

describe('عکس‌ها در مرورگر', () => {
  it('می‌نشیند و برمی‌گردد؛ رونوشت دفتر با شناسهٔ تازه هم همان عکس را می‌بیند', async () => {
    const photos = createBrowserPhotos(memoryPhotos())
    await photos.save('doc', 'p1', jpeg(1))
    expect((await photos.load('copy', 'p1'))!.size).toBe(4)
    expect(await photos.load('doc', 'nope')).toBeNull()
    await expect(photos.save('doc', 'p2', new Blob([]))).rejects.toThrow('خالی')
  })

  it('خروجی یک zip با نام فارسی است و عکس گم‌شده یا خراب بقیه را متوقف نمی‌کند', async () => {
    const table = memoryPhotos()
    const downloads: [string, Blob][] = []
    const photos = createBrowserPhotos(table, (name, blob) => downloads.push([name, blob]))
    await photos.save('doc', 'p1', jpeg(1, 2))
    await photos.save('doc', 'p3', jpeg(3))
    const files = [
      { photoId: 'p1', fileName: 'عدل 3 - فرش 3911 تا 3960 - 1.jpg' },
      { photoId: 'p2', fileName: 'عدل 3 - 1.jpg' },
      { photoId: 'p3', fileName: 'عدل 3 - 2.jpg' },
    ]
    expect(await photos.exportAll('doc', 'عکس‌ها', files)).toEqual({ path: null, missing: 1 })

    const [[name, blob]] = downloads
    expect(name).toBe('عکس‌ها.zip')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const view = new DataView(bytes.buffer)
    const found: [string, number[]][] = []
    for (let offset = 0; view.getUint32(offset, true) === 0x04034b50;) {
      expect(view.getUint16(offset + 6, true)).toBe(0x0800) // نام UTF-8
      const size = view.getUint32(offset + 18, true)
      const nameEnd = offset + 30 + view.getUint16(offset + 26, true)
      found.push([new TextDecoder().decode(bytes.subarray(offset + 30, nameEnd)), [...bytes.subarray(nameEnd + 3, nameEnd + size)]])
      offset = nameEnd + size
    }
    expect(found).toEqual([[files[0].fileName, [1, 2]], [files[2].fileName, [3]]])

    expect(await photos.exportAll('doc', 'x', [files[1]])).toEqual({ path: null, missing: 1 })
    expect(downloads).toHaveLength(1)
  })

  it('حذف دفتر عکس‌هایش را هم می‌برد، جز عکسی که دفتر دیگری دارد؛ خطای عکس جلوی حذف را نمی‌گیرد', async () => {
    const pictures = memoryPhotos()
    const store = createBrowserStore(memoryTable(), createBrowserPhotos(pictures))
    const photos = store.photos!
    const plain = withRug(newDoc('2026-09-06'), '3778')
    const target = { kind: 'row', id: plain.bales[0].rows[0].id } as const
    const doc = attachPhoto(attachPhoto(plain, target, 'mine'), target, 'shared')
    for (const id of ['mine', 'shared', 'detached']) await photos.save(doc.id, id, jpeg(1))
    await store.save(doc)
    const copy = { ...attachPhoto(plain, target, 'shared'), id: 'copy' }
    await store.save(copy)
    expect(photoFiles(copy)).toHaveLength(1)

    await store.remove(doc.id)
    expect([...pictures.records.keys()]).toEqual(['shared'])
    pictures.delete = () => Promise.reject(new Error('خراب'))
    await store.remove('copy')
    expect(await store.list()).toEqual([])
  })
})
