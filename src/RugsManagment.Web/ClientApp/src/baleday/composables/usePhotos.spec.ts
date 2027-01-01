import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { addRows, allRows, emptySpec, MAX_PHOTOS, newDoc, photosOf, removeRows, type PhotoTarget } from '../model'
import { openSession } from '../session'
import type { PhotoStore } from '../store'
import { PhotoError, shrinkImage } from './shrinkImage'
import { FULL, MAX_URLS, usePhotos } from './usePhotos'

vi.mock('./shrinkImage', async (original) => ({ ...(await original<object>()), shrinkImage: vi.fn(async (b: Blob) => b) }))

const shot = new Blob(['shot'], { type: 'image/jpeg' })
const rug = (serial: string) => ({ serial, qty: 1, lengthCm: 208, widthCm: 210, spec: emptySpec() })

function setup() {
  const added = addRows(newDoc('2027-01-01'), rug('3911'))
  if (!added.ok) throw new Error(added.problem.message)
  const session = openSession({ save: async () => undefined }, added.value.doc)
  const row: PhotoTarget = { kind: 'row', id: added.value.rowIds[0] }
  const bale: PhotoTarget = { kind: 'bale', id: session.doc.value.bales[0].id }
  const store = {
    save: vi.fn<PhotoStore['save']>(async () => undefined),
    load: vi.fn<PhotoStore['load']>(async () => shot),
    exportAll: vi.fn<PhotoStore['exportAll']>(async () => ({ path: null, missing: 0 })),
  }
  const scope = effectScope()
  const photos = scope.run(() => usePhotos(session, store))!
  /** ذخیره‌ای که تا `finish` تمام نمی‌شود */
  function slowSave() {
    let finish!: () => void
    store.save.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
    return { started: () => vi.waitFor(() => expect(store.save).toHaveBeenCalled()), finish: () => finish() }
  }
  function addRug(serial: string) {
    const r = addRows(session.doc.value, rug(serial))
    if (!r.ok) throw new Error(r.problem.message)
    session.commit(r.value.doc, `ثبت ${serial}`)
  }
  return { session, row, bale, store, photos, scope, slowSave, addRug }
}

describe('عکس گرفتن برای فرش و عدل', () => {
  let made = 0
  const revoke = vi.fn()
  beforeEach(() => {
    made = 0
    revoke.mockClear()
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++made}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke)
  })
  afterEach(() => vi.restoreAllMocks())

  it('اول عکس می‌نشیند، بعد شناسه به دفتر می‌رود', async () => {
    const { session, row, bale, photos, slowSave, store } = setup()
    const slow = slowSave()
    const adding = photos.add(row, shot)
    await slow.started()
    expect(photosOf(session.doc.value, row)).toEqual([])
    expect(photos.saving.value).toBe(1)
    slow.finish()
    expect(await adding).toBeNull()
    expect(photosOf(session.doc.value, row)).toEqual([store.save.mock.calls[0][1]])
    expect(session.undoLabel.value).toBe('عکس ۳۹۱۱')
    expect(photos.saving.value).toBe(0)
    await photos.add(bale, shot)
    expect(session.undoLabel.value).toBe('عکس عدل ۱')
  })

  it('ناکامی، سند را دست نمی‌زند، پیام فارسی دارد و عکس بعدی را متوقف نمی‌کند', async () => {
    const { session, row, photos, store } = setup()
    const before = session.doc.value
    store.save.mockRejectedValueOnce(new Error('QuotaExceededError')).mockRejectedValueOnce(new Error('دیسک پر است.'))
    expect(await photos.add(row, shot)).toBe('عکس ذخیره نشد. دوباره امتحان کنید.')
    expect(await photos.add(row, shot)).toBe('عکس ذخیره نشد. دیسک پر است.')
    vi.mocked(shrinkImage).mockRejectedValueOnce(new PhotoError('این فایل عکس نیست.'))
    expect(await photos.add(row, shot)).toBe('این فایل عکس نیست.')
    expect(session.doc.value).toBe(before)
    expect(session.undoLabel.value).toBeNull()
    expect(await photos.add(row, shot)).toBeNull()
  })

  it('فرشی که وسط ذخیرهٔ کند عکس ثبت شد گم نمی‌شود', async () => {
    const { session, row, photos, slowSave, addRug } = setup()
    const slow = slowSave()
    const adding = photos.add(row, shot)
    await slow.started()
    addRug('4000')
    slow.finish()
    expect(await adding).toBeNull()
    expect(allRows(session.doc.value).map((r) => r.serial)).toEqual(expect.arrayContaining(['3911', '4000']))
    expect(photosOf(session.doc.value, row)).toHaveLength(1)
  })

  it('فرشی که وسط کار حذف شد یا دفتری که بسته شد عکس نمی‌گیرد', async () => {
    const gone = setup()
    const slow = gone.slowSave()
    const adding = gone.photos.add(gone.row, shot)
    await slow.started()
    gone.session.commit(removeRows(gone.session.doc.value, [gone.row.id]), 'حذف')
    const after = gone.session.doc.value
    slow.finish()
    expect(await adding).toContain('دیگر در دفتر نیست')
    expect(gone.session.doc.value).toBe(after)

    const shut = setup()
    const late = shut.slowSave()
    const adding2 = shut.photos.add(shut.row, shot)
    await late.started()
    const before = shut.session.doc.value
    shut.scope.stop()
    late.finish()
    expect(await adding2).toContain('ضمیمه نشد')
    expect(shut.session.doc.value).toBe(before)
  })

  it('از سقف بیشتر نمی‌شود، حتی با چند لمس پشت هم', async () => {
    const { session, row, photos, store } = setup()
    const results = await Promise.all(Array.from({ length: MAX_PHOTOS + 2 }, () => photos.add(row, shot)))
    expect(results.filter((r) => r === null)).toHaveLength(MAX_PHOTOS)
    expect(results.at(-1)).toBe(FULL)
    expect(photosOf(session.doc.value, row)).toHaveLength(MAX_PHOTOS)
    expect(store.save).toHaveBeenCalledTimes(MAX_PHOTOS)
  })

  it('برداشتن فقط شناسه را می‌برد و «برگردان» پسش می‌آورد', async () => {
    const { session, row, photos } = setup()
    await photos.add(row, shot)
    const [id] = photosOf(session.doc.value, row)
    photos.remove(row, id)
    expect(photosOf(session.doc.value, row)).toEqual([])
    expect(session.undo()).toBe('برداشتن عکس ۳۹۱۱')
    expect(photosOf(session.doc.value, row)).toEqual([id])
    session.undo()
    expect(photosOf(session.doc.value, row)).toEqual([])
    expect(allRows(session.doc.value)).toHaveLength(1)
  })

  it('نشانی عکس یک بار ساخته و آزاد می‌شود؛ فایل گم‌شده جای خالی است', async () => {
    const { photos, store, scope } = setup()
    store.load.mockImplementation(async (_doc, id) => {
      if (id === 'bad') throw new Error('io')
      return id === 'gone' ? null : shot
    })
    for (const id of ['a', 'a', 'gone', 'bad']) expect(photos.url(id).state).toBe('loading')
    await vi.waitFor(() => expect(photos.url('bad').state).toBe('missing'))
    expect(photos.url('gone').state).toBe('missing')
    expect(photos.url('a')).toEqual({ state: 'ready', url: 'blob:1' })
    expect(made).toBe(1)

    for (let i = 0; i < MAX_URLS; i++) {
      photos.url('a')
      photos.url(`p${i}`)
      await vi.waitFor(() => expect(photos.url(`p${i}`).state).toBe('ready'))
    }
    expect(revoke).toHaveBeenCalled()
    expect(revoke).not.toHaveBeenCalledWith('blob:1') // تازه دیده شده
    scope.stop()
    expect(revoke).toHaveBeenCalledTimes(made)
  })
})
