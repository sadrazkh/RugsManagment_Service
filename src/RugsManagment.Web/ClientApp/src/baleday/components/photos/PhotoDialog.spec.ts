import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buttonWithText, click, dispatch, domGlobals, fakeDocument, FakeNode, find, mount } from '@/testing/miniDom'
import { addRows, attachPhoto, emptySpec, newDoc, photosOf, type PhotoTarget } from '@/baleday/model'
import { openSession } from '@/baleday/session'
import type { PhotoStore } from '@/baleday/store'
import PhotoDialog from '@/baleday/components/photos/PhotoDialog.vue'
import PhotoExport from '@/baleday/components/photos/PhotoExport.vue'

const shot = new Blob(['shot'], { type: 'image/jpeg' })

class FakeTrack {
  stopped = false
  private ended: (() => void)[] = []
  constructor(readonly deviceId: string) {}
  stop() {
    this.stopped = true
  }
  getSettings() {
    return { deviceId: this.deviceId }
  }
  addEventListener(_type: string, listener: () => void) {
    this.ended.push(listener)
  }
  unplug() {
    for (const listener of this.ended) listener()
  }
}

const tracks: FakeTrack[] = []
const streamOf = (deviceId: string) => {
  const track = new FakeTrack(deviceId)
  tracks.push(track)
  return { getTracks: () => [track], getVideoTracks: () => [track] }
}
const getUserMedia = vi.fn()
const enumerateDevices = vi.fn()
const memory = new Map<string, string>()

function setup() {
  const added = addRows(newDoc('2027-01-01'), { serial: '3911', qty: 1, lengthCm: 208, widthCm: 210, spec: emptySpec() })
  if (!added.ok) throw new Error(added.problem.message)
  const session = Object.assign(openSession({ save: async () => undefined }, added.value.doc), { __v_skip: true })
  const target: PhotoTarget = { kind: 'row', id: added.value.rowIds[0] }
  const photos = {
    save: vi.fn<PhotoStore['save']>(async () => undefined),
    load: vi.fn<PhotoStore['load']>(async () => shot),
    exportAll: vi.fn<PhotoStore['exportAll']>(async () => ({ path: 'C:\\عکس‌ها', missing: 0 })),
  }
  return { session, target, photos }
}

async function openDialog(s = setup()) {
  const dialog = await mount(PhotoDialog, { ...s, title: 'فرش ۳۹۱۱' }, { events: ['close'] })
  return { ...s, dialog }
}

async function openCamera(s?: ReturnType<typeof setup>) {
  const opened = await openDialog(s)
  await click(buttonWithText(opened.dialog.root, 'عکس بگیر'))
  await vi.waitFor(() => find(opened.dialog.root, 'button[aria-label="گرفتن عکس"]'))
  return opened
}

const live = () => tracks.filter((t) => !t.stopped)

describe('پنجرهٔ عکس', () => {
  beforeEach(() => {
    tracks.length = 0
    memory.clear()
    getUserMedia.mockReset().mockImplementation(async (c: { video: { deviceId?: { exact: string } } }) => streamOf(c.video.deviceId?.exact ?? 'rear'))
    enumerateDevices.mockReset().mockResolvedValue(['rear', 'front'].map((deviceId) => ({ kind: 'videoinput', deviceId })))
    for (const [name, value] of Object.entries(domGlobals())) vi.stubGlobal(name, value)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } })
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v) })
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1920, height: 1080, close() {} }))
    Object.assign(FakeNode.prototype, { showModal() {}, closest: () => null })
    Object.assign(fakeDocument, {
      visibilityState: 'visible',
      createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }), toBlob: (done: (b: Blob) => void) => done(shot) }),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('دوربین فقط با لمس باز می‌شود و دوربین پشت را می‌خواهد', async () => {
    const { dialog } = await openDialog()
    expect(getUserMedia).not.toHaveBeenCalled()
    await click(buttonWithText(dialog.root, 'عکس بگیر'))
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false })
    dialog.unmount()
  })

  it('عکس ضمیمه می‌شود و دوربین برای عکس بعدی آماده می‌ماند', async () => {
    const { dialog, session, target } = await openCamera()
    Object.assign(find(dialog.root, 'video'), { videoWidth: 1920, videoHeight: 1080 })
    for (let n = 1; n <= 2; n++) {
      await click(find(dialog.root, 'button[aria-label="گرفتن عکس"]'))
      await vi.waitFor(() => expect(photosOf(session.doc.value, target)).toHaveLength(n))
    }
    expect(live()).toHaveLength(1)
    dialog.unmount()
  })

  it('با بستن، رفتن صفحه به پشت و برداشتن پنجره، دوربین خاموش می‌شود', async () => {
    const closed = await openCamera()
    await click(buttonWithText(closed.dialog.root, 'برگشت به کار'))
    expect(closed.dialog.values('close')).toHaveLength(1)
    expect(live()).toHaveLength(0)
    closed.dialog.unmount()

    const hidden = await openCamera()
    Object.assign(fakeDocument, { visibilityState: 'hidden' })
    dispatch(fakeDocument, 'visibilitychange')
    expect(live()).toHaveLength(0)
    Object.assign(fakeDocument, { visibilityState: 'visible' })
    hidden.dialog.unmount()

    const removed = await openCamera()
    expect(live()).toHaveLength(1)
    removed.dialog.unmount()
    expect(live()).toHaveLength(0)
  })

  it('دوربینی که بعد از بستن تازه باز شد هم خاموش می‌شود', async () => {
    let answer!: (s: unknown) => void
    getUserMedia.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const { dialog } = await openDialog()
    await click(buttonWithText(dialog.root, 'عکس بگیر'))
    dialog.unmount()
    answer(streamOf('rear'))
    await vi.waitFor(() => expect(tracks[0].stopped).toBe(true))
  })

  it('بی‌اجازه، بی‌دوربین و گرفته‌شده پیام ساده دارند و «از فایل» کار می‌کند', async () => {
    for (const [name, text] of [['NotAllowedError', 'اجازهٔ دوربین'], ['NotFoundError', 'پیدا نشد'], ['NotReadableError', 'برنامهٔ دیگری']]) {
      getUserMedia.mockRejectedValueOnce(Object.assign(new Error(), { name }))
      const { dialog, session, target } = await openDialog()
      await click(buttonWithText(dialog.root, 'عکس بگیر'))
      await vi.waitFor(() => expect(find(dialog.root, '[role="alert"]').textContent).toContain(text))
      const input = find(dialog.root, 'input[type="file"]')
      Object.assign(input, { files: [shot, shot] })
      dispatch(input, 'change')
      await vi.waitFor(() => expect(photosOf(session.doc.value, target)).toHaveLength(2))
      dialog.unmount()
    }
  })

  it('انصراف از انتخاب فایل پنجره را نمی‌بندد', async () => {
    const { dialog } = await openDialog()
    dispatch(find(dialog.root, 'input[type="file"]'), 'cancel')
    expect(dialog.values('close')).toHaveLength(0)
    dialog.unmount()
  })

  it('عوض کردن دوربین، قبلی را اول می‌بندد، از خراب رد می‌شود و انتخاب را یادش می‌ماند', async () => {
    enumerateDevices.mockResolvedValue(['rear', 'infrared', 'front'].map((deviceId) => ({ kind: 'videoinput', deviceId })))
    const { dialog } = await openCamera()
    await vi.waitFor(() => expect(enumerateDevices).toHaveBeenCalled())
    getUserMedia.mockImplementationOnce(async () => {
      expect(live()).toHaveLength(0)
      throw Object.assign(new Error(), { name: 'NotReadableError' })
    })
    await click(buttonWithText(dialog.root, 'عوض کردن دوربین'))
    await vi.waitFor(() => expect(live().map((t) => t.deviceId)).toEqual(['front']))
    await vi.waitFor(() => expect([...memory.values()]).toEqual(['front']))
    live()[0].unplug()
    await vi.waitFor(() => expect(find(dialog.root, '[role="alert"]').textContent).toContain('قطع شد'))
    dialog.unmount()
  })

  it('بستن وسط ذخیره صبر می‌کند، ولی راه برگشت بسته نمی‌ماند', async () => {
    const s = setup()
    let finish!: () => void
    s.photos.save.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)))
    const { dialog, session, target } = await openCamera(s)
    Object.assign(find(dialog.root, 'video'), { videoWidth: 1920, videoHeight: 1080 })
    await click(find(dialog.root, 'button[aria-label="گرفتن عکس"]'))
    await vi.waitFor(() => expect(s.photos.save).toHaveBeenCalled())
    await click(buttonWithText(dialog.root, 'برگشت به کار'))
    expect(live()).toHaveLength(0)
    expect(dialog.values('close')).toHaveLength(0)
    buttonWithText(dialog.root, 'صبر نمی‌کنم')
    finish()
    await vi.waitFor(() => expect(dialog.values('close')).toHaveLength(1))
    expect(photosOf(session.doc.value, target)).toHaveLength(1)
    dialog.unmount()
  })
})

describe('بستن با ذخیرهٔ ناموفق', () => {
  it('پیام ناکامی پیش از بسته شدن گم نمی‌شود', async () => {
    for (const [name, value] of Object.entries(domGlobals())) vi.stubGlobal(name, value)
    Object.assign(FakeNode.prototype, { showModal() {}, closest: () => null })
    vi.stubGlobal('createImageBitmap', async () => ({ width: 10, height: 10, close() {} }))
    const s = setup()
    let fail!: () => void
    s.photos.save.mockImplementation(() => new Promise<void>((_, reject) => (fail = () => reject(new Error('io')))))
    const { dialog } = await openDialog(s)
    const input = find(dialog.root, 'input[type="file"]')
    Object.assign(input, { files: [shot] })
    dispatch(input, 'change')
    await vi.waitFor(() => expect(s.photos.save).toHaveBeenCalled())
    await click(buttonWithText(dialog.root, 'برگشت به کار'))
    fail()
    await vi.waitFor(() => expect(find(dialog.root, '[role="alert"]').textContent).toContain('ذخیره نشد'))
    await new Promise((r) => setTimeout(r, 30))
    expect(dialog.values('close')).toHaveLength(0)
    dialog.unmount()
    vi.unstubAllGlobals()
  })
})

describe('ذخیرهٔ عکس‌ها در پایان کار', () => {
  beforeEach(() => {
    for (const [name, value] of Object.entries(domGlobals())) vi.stubGlobal(name, value)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('دفتر بی‌عکس چیزی نشان نمی‌دهد', async () => {
    const { session, photos } = setup()
    const panel = await mount(PhotoExport, { session, photos, name: 'بار' })
    expect(panel.root.textContent).toBe('')
  })

  it('مسیر و شمار گم‌شده‌ها را می‌گوید؛ خطا فقط پیام است', async () => {
    const { session, target, photos } = setup()
    session.commit(attachPhoto(attachPhoto(session.doc.value, target, 'p1'), target, 'p2'), 'عکس')
    photos.exportAll.mockResolvedValueOnce({ path: 'D:\\x', missing: 1 }).mockRejectedValueOnce(new Error('io'))
    const panel = await mount(PhotoExport, { session, photos, name: 'بار' })
    expect(panel.root.textContent).toContain('۲ عکس')
    const button = buttonWithText(panel.root, 'ذخیرهٔ عکس‌ها')
    await click(button)
    await vi.waitFor(() => expect(find(panel.root, '[role="status"]').textContent).toBe('۱ عکس پیدا نشد؛ بقیه اینجاست: D:\\x'))
    expect(photos.exportAll).toHaveBeenCalledWith(session.doc.value.id, 'بار', expect.arrayContaining([expect.objectContaining({ photoId: 'p1' })]))
    await click(button)
    await vi.waitFor(() => expect(find(panel.root, '[role="status"]').textContent).toContain('ذخیره نشد'))
  })
})
