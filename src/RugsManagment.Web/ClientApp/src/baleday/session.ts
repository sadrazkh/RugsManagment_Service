/**
 * یک نشست کار روی دفتر: سند باز، «برگردان» و «دوباره»، و ذخیرهٔ خودکار.
 *
 * هر تغییر همان لحظه ذخیره می‌شود و دکمهٔ «ذخیره» وجود ندارد: کسی که وسط انبار فرش می‌زند نباید یادش بماند. ذخیره‌ها
 * یکی‌یکی‌اند و اگر وسط یکی چند تغییر دیگر بیاید فقط آخرین حالت نوشته می‌شود. ذخیرهٔ ناموفق هر چند ثانیه دوباره امتحان
 * می‌شود و تا درست نشده `saveState` روی `error` می‌ماند.
 */
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import type { BaleDoc } from './model'
import type { BaleDayStore } from './store'

export type SaveState = 'saved' | 'saving' | 'error'

const HISTORY_LIMIT = 200
const RETRY_MS = 3000

interface HistoryEntry {
  doc: BaleDoc
  label: string
}

export interface BaleDaySession {
  doc: ShallowRef<BaleDoc>
  saveState: ShallowRef<SaveState>
  /** متن کاری که «برگردان» پس می‌گیرد، یا null. */
  undoLabel: ComputedRef<string | null>
  redoLabel: ComputedRef<string | null>
  /** تغییر با برگشت؛ `label` فارسی و کوتاه («ثبت ۳۷۷۸»). سند یکسان کاری نمی‌کند. */
  commit(next: BaleDoc, label: string): void
  /** تغییر بی‌برگشت (عوض کردن عدل جاری، مهر خروجی): ذخیره می‌شود ولی در تاریخچه نمی‌آید. */
  replace(next: BaleDoc): void
  undo(): string | null
  redo(): string | null
  /** تا وقتی همه‌چیز نوشته شود صبر می‌کند؛ با خطای ذخیره reject می‌شود. */
  flush(): Promise<void>
  /** بعد از این، نشست چیزی نمی‌نویسد: سند کهنه‌اش نباید روی نسخهٔ تازه‌تر یا دفتر حذف‌شده بنشیند. اول `flush` کنید. */
  dispose(): void
}

export function openSession(store: Pick<BaleDayStore, 'save'>, initial: BaleDoc): BaleDaySession {
  const doc = shallowRef(initial)
  const saveState = shallowRef<SaveState>('saved')
  const past = shallowRef<HistoryEntry[]>([])
  const future = shallowRef<HistoryEntry[]>([])

  let dirty = false
  let running: Promise<void> | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  async function drain(): Promise<void> {
    while (dirty) {
      dirty = false
      try {
        await store.save(doc.value)
      } catch (error) {
        dirty = true
        saveState.value = 'error'
        if (!disposed) retry = setTimeout(() => void save().catch(() => undefined), RETRY_MS)
        throw error
      }
    }
    saveState.value = 'saved'
  }

  function save(): Promise<void> {
    clearTimeout(retry)
    if (!running) {
      if (saveState.value !== 'error') saveState.value = 'saving'
      running = drain().finally(() => {
        running = null
      })
    }
    return running
  }

  function set(next: BaleDoc) {
    if (disposed) return
    // ویندوز گاهی ساعت را عقب می‌برد؛ مهر زمان باید همیشه جلو برود، چون «کدام نسخه تازه‌تر است» از همین فهمیده می‌شود
    const stamp = Math.max(Date.now(), (Date.parse(doc.value.updatedAt) || 0) + 1)
    doc.value = { ...next, updatedAt: new Date(stamp).toISOString() }
    dirty = true
    save().catch(() => undefined)
  }

  return {
    doc,
    saveState,
    undoLabel: computed(() => past.value.at(-1)?.label ?? null),
    redoLabel: computed(() => future.value.at(-1)?.label ?? null),
    commit(next, label) {
      if (next === doc.value) return
      past.value = [...past.value.slice(-(HISTORY_LIMIT - 1)), { doc: doc.value, label }]
      future.value = []
      set(next)
    },
    replace(next) {
      if (next !== doc.value) set(next)
    },
    undo() {
      const entry = past.value.at(-1)
      if (!entry) return null
      past.value = past.value.slice(0, -1)
      future.value = [...future.value, { doc: doc.value, label: entry.label }]
      set(entry.doc)
      return entry.label
    },
    redo() {
      const entry = future.value.at(-1)
      if (!entry) return null
      future.value = future.value.slice(0, -1)
      past.value = [...past.value, { doc: doc.value, label: entry.label }]
      set(entry.doc)
      return entry.label
    },
    flush: () => (dirty || running ? save() : Promise.resolve()),
    dispose() {
      disposed = true
      clearTimeout(retry)
    },
  }
}
