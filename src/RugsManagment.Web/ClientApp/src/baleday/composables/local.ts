/**
 * یادداشت‌های هم‌زمان کنار انبار اصلی. `localStorage` تنها جایی است که همان لحظه و بی انتظار می‌نویسد؛ پس اگر برنامه
 * وسط کار بسته شود یا انبار اصلی ننویسد، آخرین کلید هم اینجاست. خودش ممکن است پر یا بسته باشد: هیچ خطایش کار را نمی‌خواباند.
 */
import { parseDoc, serializeDoc, type BaleDoc } from '../model'

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** null یعنی پاک شود. */
export function writeLocal(key: string, text: string | null): void {
  try {
    if (text === null) localStorage.removeItem(key)
    else localStorage.setItem(key, text)
  } catch {
    // انبار اصلی هنوز هست
  }
}

// ── فرش نیمه‌کاره ──

const draftKey = (docId: string) => `baleday:draft:${docId}`

export const draftSlot = (docId: string) => ({
  read: () => readLocal(draftKey(docId)),
  write: (text: string | null) => writeLocal(draftKey(docId), text),
})

// ── تغییری که هنوز «ذخیره شد» نگرفته ──

const PENDING = 'baleday:pending:'

export interface Pending {
  doc: BaleDoc
  /**
   * `updatedAt` نسخه‌هایی که همین پنجره در انبار دیده یا فرستاده؛ خالی یعنی هرگز نوشته نشده. اگر نسخهٔ انبار یکی از
   * این‌ها نباشد، کس دیگری آن را جلو برده و نباید رویش نوشت.
   */
  known: string[]
  /** انبار واقعاً آن را ننوشته بود؛ وگرنه یادداشتِ عقب‌تر از انبار فقط یک نوشتهٔ کهنه است */
  refused: boolean
}

export function writePending(doc: BaleDoc, known: readonly string[], refused = false): void {
  writeLocal(PENDING + doc.id, JSON.stringify({ known, refused, file: serializeDoc(doc) }))
}

export const clearPending = (docId: string): void => writeLocal(PENDING + docId, null)

export function readPendings(): Pending[] {
  const out: Pending[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(PENDING)) continue
      const pending = parsePending(localStorage.getItem(key) ?? '')
      if (pending) out.push(pending)
    }
  } catch {
    // بی یادداشت، همان انبار اصلی ملاک است
  }
  return out
}

function parsePending(text: string): Pending | null {
  try {
    const raw = JSON.parse(text) as { known?: unknown; refused?: unknown; file?: unknown } | null
    const doc = typeof raw?.file === 'string' ? parseDoc(raw.file) : null
    const known = Array.isArray(raw?.known) ? raw.known.filter((k): k is string => typeof k === 'string') : []
    return doc && { doc, known, refused: raw?.refused === true }
  } catch {
    return null
  }
}

/** دفتر حذف‌شده یا جایگزین‌شده نباید با یادداشت قدیمی زنده شود. */
export function forgetLocal(docId: string): void {
  clearPending(docId)
  writeLocal(draftKey(docId), null)
}
