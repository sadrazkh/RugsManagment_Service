/**
 * دفترها در IndexedDB همین مرورگر. هر دفتر یک رکورد است و متنش همان قالب فایل پشتیبان (`serializeDoc`)، پس هر چه
 * خوانده می‌شود از سنجش `parseDoc` رد شده.
 *
 * `rev` با هر ذخیره یکی بالا می‌رود و هر پنجره شمارهٔ آخرین نسخه‌ای را که دیده نگه می‌دارد: اگر دفتری در پنجرهٔ دیگری
 * جلوتر رفته باشد، ذخیرهٔ پنجرهٔ قدیمی رد می‌شود، نه اینکه بی‌صدا فرش‌های تازه را پاک کند.
 */
import { docTotals, parseDoc, serializeDoc, type BaleDoc } from '../model'
import type { BaleDayStore, DocSummary } from '../store'
import { createBrowserPhotos, downloadBlob, type BrowserPhotos } from './browserPhotos'
import { connect } from './idb'

export interface DocRecord {
  id: string
  rev: number
  /** حذف نرم: از فهرست می‌رود ولی متنش می‌ماند */
  deletedAt: string | null
  summary: DocSummary
  text: string
}

/** درز آزمون: جدولی که خواندن و نوشتنِ یک رکورد در آن یک کار اتمی است. */
export interface RecordTable {
  all(): Promise<DocRecord[]>
  get(id: string): Promise<DocRecord | undefined>
  /** خواندن، تصمیم و نوشتن در یک تراکنش؛ خطای `change` چیزی نمی‌نویسد و همان خطا بیرون می‌آید. */
  update(id: string, change: (current: DocRecord | undefined) => DocRecord): Promise<void>
}

// هر سه پیام می‌گویند چه چیزی از دست می‌رود و پیش از بستن پنجره چه باید کرد؛ خودِ «ذخیره نشد» کافی نیست
const RESCUE = 'اول از همین پنجره «پایان کار» و «خروجی اکسل» را بزنید، بعد ببندیدش.'
const CHANGED_ELSEWHERE =
  `این دفتر در پنجرهٔ دیگری جلوتر رفته است. هر فرشی که از آن به بعد در این پنجره زده‌اید ذخیره نشده و با بستنش از دست می‌رود؛ ${RESCUE}`
const DELETED_ELSEWHERE = `این دفتر در پنجرهٔ دیگری حذف شده است و آنچه در این پنجره است دیگر ذخیره نمی‌شود. اگر لازمش دارید، ${RESCUE}`
const NEWER_HERE = 'نسخهٔ تازه‌تری از این دفتر روی همین دستگاه هست؛ نسخهٔ قدیمی‌تر رویش نوشته نشد.'
const UNREADABLE = 'این دفتر خراب است یا با نسخهٔ دیگری از برنامه ساخته شده و این‌جا باز نمی‌شود.'

export function createBrowserStore(table: RecordTable = indexedDbTable(), photos: BrowserPhotos = createBrowserPhotos()): BaleDayStore {
  const seen = new Map<string, number>()
  let unreadable: readonly string[] = []
  let askedToPersist = false

  return {
    kind: 'browser',
    photos,
    unreadable: () => unreadable,

    async list() {
      const live = (await table.all()).filter((r) => r.deletedAt === null)
      const broken = new Set(live.filter((r) => !parseDoc(r.text)))
      unreadable = [...broken].map((r) => r.id)
      return live
        .filter((r) => !broken.has(r))
        .map((r) => r.summary)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    },

    async load(id) {
      const record = await table.get(id)
      if (!record || record.deletedAt !== null) return null
      const doc = parseDoc(record.text)
      // null یعنی «نیست» و صفحه شاید روی همین شناسه بنویسد؛ دفتری که هست ولی خوانده نمی‌شود باید خطا باشد
      if (!doc) throw new Error(UNREADABLE)
      seen.set(id, record.rev)
      return doc
    },

    async save(doc) {
      const text = serializeDoc(doc)
      if (!parseDoc(text)) throw new Error('این دفتر خراب است و ذخیره نشد.')
      let rev = 1
      await table.update(doc.id, (current) => {
        if (current) assertNotNewer(current, doc, seen.get(doc.id))
        rev = (current?.rev ?? 0) + 1
        return { id: doc.id, rev, deletedAt: null, summary: summaryOf(doc), text }
      })
      seen.set(doc.id, rev)

      // بی این اجازه مرورگر می‌تواند هنگام پر شدن دیسک دفتر را پاک کند؛ رد شدنش مانع کار نیست
      if (!askedToPersist) {
        askedToPersist = true
        void navigator.storage?.persist?.().catch(() => false)
      }
    },

    async remove(id) {
      const record = await table.get(id)
      if (!record || record.deletedAt !== null) return
      let rev = record.rev
      await table.update(id, (current) => {
        const latest = current ?? record
        rev = latest.rev + 1
        return { ...latest, rev, deletedAt: new Date().toISOString() }
      })
      seen.set(id, rev)

      // عکس‌ها برای جا باز کردن پاک می‌شوند؛ اگر نشد حذفِ دفتر همچنان انجام شده است. دفترِ ناخوانا هم شاید عکسی را
      // بخواهد، پس متن خام نگاه می‌شود
      const used = (await table.all()).filter((r) => r.deletedAt === null).map((r) => r.text)
      await photos.forget(id, photoIdsIn(record.text), (photoId) => used.some((text) => text.includes(photoId))).catch(() => undefined)
    },

    exportFile(fileName, bytes, mime) {
      downloadBlob(fileName, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }))
      return Promise.resolve(null)
    },
  }
}

/** دفتری که این پنجره هرگز باز نکرده (فایل پشتیبان) فقط روی نسخهٔ قدیمی‌تر یا حذف‌شده می‌نشیند. */
function assertNotNewer(current: DocRecord, doc: BaleDoc, seenRev: number | undefined) {
  if (seenRev === current.rev) return
  if (current.deletedAt !== null) {
    if (seenRev !== undefined) throw new Error(DELETED_ELSEWHERE)
    return
  }
  if (seenRev !== undefined) throw new Error(CHANGED_ELSEWHERE)
  if (current.summary.updatedAt > doc.updatedAt) throw new Error(NEWER_HERE)
}

function photoIdsIn(text: string): string[] {
  return parseDoc(text)?.bales.flatMap((b) => [...(b.photos ?? []), ...b.rows.flatMap((r) => r.photos ?? [])]) ?? []
}

function summaryOf(doc: BaleDoc): DocSummary {
  const { bales, pieces } = docTotals(doc)
  return { id: doc.id, title: doc.title, date: doc.date, updatedAt: doc.updatedAt, bales, pieces }
}

// ── IndexedDB ───────────────────────────────────────────────────────────

const STORE = 'docs'
const FAILED = 'روی دستگاه ذخیره نشد؛ شاید حافظه‌اش پر است.'

export function indexedDbTable(): RecordTable {
  const db = connect('baleday', (d) => { d.createObjectStore(STORE, { keyPath: 'id' }) })
  return {
    all: () => db.read(STORE, (s) => s.getAll() as IDBRequest<DocRecord[]>),
    get: (id) => db.read(STORE, (s) => s.get(id) as IDBRequest<DocRecord | undefined>),
    update: (id, change) => db.write(STORE, FAILED, (s, refuse) => {
      const current = s.get(id) as IDBRequest<DocRecord | undefined>
      current.onsuccess = () => {
        try {
          s.put(change(current.result))
        } catch (error) {
          refuse(error)
        }
      }
    }),
  }
}
