import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newDoc, type BaleDoc } from './model'
import { openSession } from './session'

const titled = (doc: BaleDoc, title: string): BaleDoc => ({ ...doc, title })

describe('نشست دفتر', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('هر تغییر ذخیره می‌شود و تغییرهای وسط یک ذخیره یکی می‌شوند', async () => {
    const saved: string[] = []
    let release: () => void = () => undefined
    const save = vi.fn((d: BaleDoc) => new Promise<void>((resolve) => {
      release = () => { saved.push(d.title); resolve() }
    }))
    const s = openSession({ save }, newDoc('2026-09-06'))
    s.commit(titled(s.doc.value, 'a'), 'a')
    expect(s.saveState.value).toBe('saving')
    s.commit(titled(s.doc.value, 'b'), 'b')
    s.commit(titled(s.doc.value, 'c'), 'c')
    const done = s.flush()
    release()
    await vi.advanceTimersByTimeAsync(0)
    release()
    await done
    expect(saved).toEqual(['a', 'c'])
    expect(s.saveState.value).toBe('saved')
  })

  it('ذخیرهٔ ناموفق خودش دوباره امتحان می‌شود', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined)
    const s = openSession({ save }, newDoc('2026-09-06'))
    s.commit(titled(s.doc.value, 'x'), 'x')
    await vi.advanceTimersByTimeAsync(0)
    expect(s.saveState.value).toBe('error')
    await vi.advanceTimersByTimeAsync(3000)
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.lastCall?.[0].title).toBe('x')
    expect(s.saveState.value).toBe('saved')
  })

  it('برگردان و دوباره؛ تغییر تازه «دوباره» را پاک می‌کند', () => {
    const s = openSession({ save: () => Promise.resolve() }, titled(newDoc('2026-09-06'), '0'))
    s.commit(titled(s.doc.value, '1'), 'یک')
    s.commit(titled(s.doc.value, '2'), 'دو')
    expect(s.undo()).toBe('دو')
    expect(s.doc.value.title).toBe('1')
    expect(s.redo()).toBe('دو')
    expect(s.doc.value.title).toBe('2')
    s.undo()
    s.commit(titled(s.doc.value, '3'), 'سه')
    expect(s.redo()).toBeNull()
    expect(s.undoLabel.value).toBe('سه')
  })
})

describe('نشست بسته‌شده', () => {
  it('دیگر چیزی نمی‌نویسد و سندش عوض نمی‌شود', async () => {
    const saved: string[] = []
    const first = newDoc('2027-01-01')
    const session = openSession({ save: async (d) => void saved.push(d.title) }, first)
    session.dispose()
    session.commit({ ...first, title: 'دیر رسید' }, 'x')
    await session.flush()
    expect(saved).toEqual([])
    expect(session.doc.value).toBe(first)
  })
})
