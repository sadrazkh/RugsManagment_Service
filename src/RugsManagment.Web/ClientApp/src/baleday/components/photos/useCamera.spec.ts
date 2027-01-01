import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useCamera } from './useCamera'

class FakeTrack {
  stopped = false
  unplug = () => {}
  constructor(readonly deviceId: string) {}
  stop() {
    this.stopped = true
  }
  getSettings() {
    return { deviceId: this.deviceId }
  }
  addEventListener(_type: string, listener: () => void) {
    this.unplug = listener
  }
}

const tracks: FakeTrack[] = []
const live = () => tracks.filter((t) => !t.stopped).map((t) => t.deviceId)
function streamOf(deviceId: string) {
  const track = new FakeTrack(deviceId)
  tracks.push(track)
  return { getTracks: () => [track], getVideoTracks: () => [track] }
}
const refuse = (name: string) => Object.assign(new Error(), { name })

const getUserMedia = vi.fn()
const memory = new Map<string, string>()
let page: { visibilityState: string; hide: () => void }

function open() {
  const scope = effectScope()
  return { scope, camera: scope.run(useCamera)! }
}

describe('دوربین زنده', () => {
  beforeEach(() => {
    tracks.length = 0
    memory.clear()
    getUserMedia.mockReset().mockImplementation(async (c: { video: { deviceId?: { exact: string } } }) => streamOf(c.video.deviceId?.exact ?? 'rear'))
    const enumerateDevices = async () => ['rear', 'infrared', 'front'].map((deviceId) => ({ kind: 'videoinput', deviceId }))
    page = { visibilityState: 'visible', hide: () => {} }
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } })
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v) })
    vi.stubGlobal(
      'document',
      Object.assign(page, { addEventListener: (_: string, listener: () => void) => (page.hide = listener), removeEventListener: () => (page.hide = () => {}) }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('خودش باز نمی‌شود؛ با درخواست، دوربین پشت را بی صدا می‌خواهد', async () => {
    const { camera, scope } = open()
    expect(getUserMedia).not.toHaveBeenCalled()
    await camera.start()
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false })
    expect(camera.state.value).toBe('live')
    scope.stop()
  })

  it('با بستن، برداشتن صفحه و رفتن به پشت خاموش می‌شود', async () => {
    const closed = open()
    await closed.camera.start()
    closed.camera.stop()
    expect(live()).toEqual([])
    closed.scope.stop()

    const removed = open()
    await removed.camera.start()
    removed.scope.stop()
    expect(live()).toEqual([])

    const hidden = open()
    await hidden.camera.start()
    page.visibilityState = 'hidden'
    page.hide()
    expect(live()).toEqual([])
    expect(hidden.camera.problem.value).toContain('بسته شد')
  })

  it('جریانی که بعد از بستن تازه می‌رسد هم خاموش می‌شود', async () => {
    let answer!: (stream: unknown) => void
    getUserMedia.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const { camera, scope } = open()
    const starting = camera.start()
    scope.stop()
    answer(streamOf('rear'))
    await starting
    expect(live()).toEqual([])
    expect(camera.state.value).toBe('off')
  })

  it('بی‌اجازه، بی‌دوربین و گرفته‌شده هر کدام پیام ساده دارند و دوباره باز می‌شود', async () => {
    const { camera, scope } = open()
    for (const [name, text] of [['NotAllowedError', 'اجازهٔ دوربین'], ['NotFoundError', 'پیدا نشد'], ['NotReadableError', 'برنامهٔ دیگری']]) {
      getUserMedia.mockRejectedValueOnce(refuse(name))
      await camera.start()
      expect(camera.problem.value).toContain(text)
      expect(camera.state.value).toBe('off')
    }
    await camera.start()
    expect(camera.problem.value).toBe('')
    expect(live()).toEqual(['rear'])
    scope.stop()
  })

  it('عوض کردن: اول قبلی بسته می‌شود، از خراب رد می‌شود و انتخاب یادش می‌ماند', async () => {
    const first = open()
    await first.camera.start()
    getUserMedia.mockImplementationOnce(async () => {
      expect(live()).toEqual([])
      throw refuse('NotReadableError')
    })
    await first.camera.next()
    expect(live()).toEqual(['front'])
    first.scope.stop()

    const second = open()
    await second.camera.start()
    expect(live()).toEqual(['front'])
    second.scope.stop()

    // همان دوربین دیگر وصل نیست
    const third = open()
    getUserMedia.mockRejectedValueOnce(refuse('OverconstrainedError'))
    await third.camera.start()
    expect(live()).toEqual(['rear'])
    tracks.at(-1)!.unplug()
    expect(live()).toEqual([])
    expect(third.camera.problem.value).toContain('قطع شد')
  })
})
