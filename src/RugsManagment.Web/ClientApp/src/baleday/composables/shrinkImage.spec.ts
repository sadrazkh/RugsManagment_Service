import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fitWithin, MAX_SOURCE_BYTES, PhotoError, shrinkImage } from './shrinkImage'

const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' })

function fakeCanvas(output: Blob | null = jpeg) {
  const canvas = {
    width: 0,
    height: 0,
    drawn: null as unknown[] | null,
    encoded: null as unknown[] | null,
    getContext: () => ({ fillRect: () => undefined, drawImage: (...args: unknown[]) => (canvas.drawn = args) }),
    toBlob(done: (b: Blob | null) => void, ...args: unknown[]) {
      canvas.encoded = args
      done(output)
    },
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  return canvas
}

describe('کوچک کردن عکس', () => {
  const close = vi.fn()
  const open = vi.fn(async (..._args: unknown[]) => ({ width: 4000, height: 3000, close }))
  beforeEach(() => vi.stubGlobal('createImageBitmap', open))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('ضلع بزرگ ۱۶۰۰ می‌شود، نسبت می‌ماند و عکس کوچک بزرگ نمی‌شود', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(9000, 2)).toEqual({ width: 1600, height: 1 })
  })

  it('جهت EXIF رعایت و JPEG ساخته می‌شود و حافظه آزاد می‌شود', async () => {
    const canvas = fakeCanvas()
    const source = new Blob(['raw'], { type: 'image/png' })
    expect(await shrinkImage(source)).toBe(jpeg)
    expect(open).toHaveBeenCalledWith(source, { imageOrientation: 'from-image' })
    expect(canvas.drawn?.slice(1)).toEqual([0, 0, 1600, 1200])
    expect(canvas.encoded).toEqual(['image/jpeg', 0.8])
    expect(close).toHaveBeenCalledOnce()
    expect([canvas.width, canvas.height]).toEqual([0, 0])
  })

  it('غیر عکس، خالی و خیلی سنگین بی باز کردن رد می‌شوند', async () => {
    const heavy = { size: MAX_SOURCE_BYTES + 1, type: 'image/jpeg' } as Blob
    for (const bad of [new Blob(['x'], { type: 'application/pdf' }), new Blob([], { type: 'image/png' }), heavy]) {
      await expect(shrinkImage(bad)).rejects.toBeInstanceOf(PhotoError)
    }
    expect(open).not.toHaveBeenCalled()
  })

  it('عکس خراب پیام فارسی دارد؛ شکست ساخت هم حافظه را آزاد می‌کند', async () => {
    open.mockRejectedValueOnce(new Error('InvalidStateError'))
    await expect(shrinkImage(new Blob(['x']))).rejects.toThrow('باز نشد')
    fakeCanvas(null)
    await expect(shrinkImage(new Blob(['x']))).rejects.toBeInstanceOf(PhotoError)
    expect(close).toHaveBeenCalledOnce()
  })
})
