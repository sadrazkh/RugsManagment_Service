/**
 * جای ذخیره در برنامهٔ ویندوز (src/BaleDay.Desktop): هر کار یک پیام `{ id, op, args }` از راه پل WebView2 است و پاسخش
 * `{ id, ok, result | error }`. سمت ویندوز فقط بعد از نشستن فایل روی دیسک پاسخ می‌دهد، پس `save` هم همان‌وقت برمی‌گردد.
 */
import { newId } from '@/lib/ids'
import { docTotals, parseDoc, serializeDoc, type BaleDoc } from '../model'
import type { BaleDayStore, DocSummary, PhotoStore } from '../store'

/** با `WebAssets.Origin` در سمت ویندوز یکی است. */
const HOST = 'baleday.invalid'
/** با `ExportWriter.MaxBytes` یکی است. */
const MAX_EXPORT_BYTES = 50_000_000

type Op = 'list' | 'load' | 'save' | 'remove' | 'export' | 'photoSave' | 'photoLoad' | 'photoExport'

/** پاسخی که تا این‌وقت نرسد گم شده حساب می‌شود؛ نشست خودش ذخیره را دوباره می‌فرستد. */
const TIMEOUT_MS: Record<Op, number> = {
  list: 30_000,
  load: 30_000,
  save: 30_000,
  remove: 30_000,
  export: 120_000,
  photoSave: 60_000,
  photoLoad: 60_000,
  photoExport: 600_000,
}

interface WebViewBridge {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
}

interface HostGlobals {
  chrome?: { webview?: WebViewBridge }
  location?: { hostname?: string }
  /** برنامهٔ ویندوز پیش از بسته شدن می‌پرسد؛ صفر یعنی هیچ درخواستی بی‌پاسخ نمانده. */
  __baledayPending?: () => number
}

const host = () => globalThis as unknown as HostGlobals

/** نشانی هم سنجیده می‌شود: برنامه‌های دیگری هم WebView2 دارند و همین صفحه ممکن است از سایت در آن‌ها باز شود. */
export function isDesktop(): boolean {
  return typeof host().chrome?.webview?.postMessage === 'function' && host().location?.hostname === HOST
}

interface Waiting {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

function connect(webview: WebViewBridge) {
  const waiting = new Map<string, Waiting>()

  function take(id: string): Waiting | undefined {
    const entry = waiting.get(id)
    if (entry) {
      waiting.delete(id)
      clearTimeout(entry.timer)
    }
    return entry
  }

  webview.addEventListener('message', ({ data }) => {
    if (typeof data !== 'object' || data === null) return
    const reply = data as { id?: unknown; ok?: unknown; result?: unknown; error?: unknown }
    const entry = typeof reply.id === 'string' ? take(reply.id) : undefined
    if (!entry) return
    if (reply.ok === true) entry.resolve(reply.result)
    else entry.reject(new Error(typeof reply.error === 'string' && reply.error ? reply.error : 'برنامهٔ ویندوز کار را انجام نداد.'))
  })

  host().__baledayPending = () => waiting.size

  return function call(op: Op, args: Record<string, unknown> = {}): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = newId()
      const timer = setTimeout(() => {
        take(id)?.reject(new Error('برنامهٔ ویندوز پاسخ نداد.'))
      }, TIMEOUT_MS[op])
      waiting.set(id, { resolve, reject, timer })
      try {
        webview.postMessage({ id, op, args })
      } catch {
        take(id)?.reject(new Error('پیام به برنامهٔ ویندوز نرسید.'))
      }
    })
  }
}

function toBase64(bytes: Uint8Array): string {
  // تکه‌تکه، چون fromCharCode با ده‌ها هزار آرگومان خطا می‌دهد
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  return btoa(parts.join(''))
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** شناسهٔ دفتری که شکلش را نمی‌شناسیم (نسخهٔ تازه‌تر برنامه)؛ ویندوز پیش از فرستادن دیده که `doc.id` دارد. */
function idIn(text: unknown): string {
  try {
    const id = (JSON.parse(String(text)) as { doc?: { id?: unknown } } | null)?.doc?.id
    return typeof id === 'string' ? id : '?'
  } catch {
    return '?'
  }
}

function summaryOf(doc: BaleDoc): DocSummary {
  const { bales, pieces } = docTotals(doc)
  return { id: doc.id, title: doc.title, date: doc.date, updatedAt: doc.updatedAt, bales, pieces }
}

export function createDesktopStore(): BaleDayStore {
  const webview = host().chrome?.webview
  if (!webview) throw new Error('این صفحه داخل برنامهٔ ویندوز باز نشده است.')
  const call = connect(webview)
  let unreadable: readonly string[] = []

  const photos: PhotoStore = {
    async save(docId, photoId, jpeg) {
      await call('photoSave', { docId, photoId, base64: toBase64(new Uint8Array(await jpeg.arrayBuffer())) })
    },
    async load(docId, photoId) {
      const base64 = await call('photoLoad', { docId, photoId })
      return typeof base64 === 'string' ? new Blob([fromBase64(base64)], { type: 'image/jpeg' }) : null
    },
    async exportAll(docId, name, files) {
      const reply = (await call('photoExport', { docId, name, files: files.map(({ photoId, fileName }) => ({ photoId, fileName })) })) as {
        path?: unknown
        missing?: unknown
      } | null
      if (typeof reply?.missing !== 'number') throw new Error('معلوم نشد عکس‌ها کجا ذخیره شد.')
      return { path: typeof reply.path === 'string' ? reply.path : null, missing: reply.missing }
    },
  }

  return {
    kind: 'desktop',
    photos,

    async list() {
      const reply = (await call('list')) as { texts?: unknown; unreadable?: unknown } | null
      if (!Array.isArray(reply?.texts) || !Array.isArray(reply.unreadable)) throw new Error('فهرست دفترها خوانده نشد.')
      const missed = (reply.unreadable as unknown[]).map(String)
      const summaries: DocSummary[] = []
      for (const text of reply.texts as unknown[]) {
        const doc = typeof text === 'string' ? parseDoc(text) : null
        if (doc) summaries.push(summaryOf(doc))
        else missed.push(idIn(text))
      }
      unreadable = missed
      // ISO همیشه UTC است، پس ترتیب متنی همان ترتیب زمان است
      return summaries.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    },

    unreadable: () => unreadable,

    async load(id) {
      const text = await call('load', { docId: id })
      if (text === null) return null
      const doc = typeof text === 'string' ? parseDoc(text) : null
      // null یعنی «نیست» و صفحه شاید دفتر تازه بسازد؛ دفتری که هست ولی خوانده نمی‌شود باید خطا باشد
      if (!doc) throw new Error('این دفتر با نسخهٔ دیگری از برنامه ساخته شده و اینجا باز نمی‌شود.')
      return doc
    },

    async save(doc) {
      await call('save', { docId: doc.id, text: serializeDoc(doc) })
    },

    async remove(id) {
      await call('remove', { docId: id })
    },

    async exportFile(fileName, bytes) {
      if (bytes.length > MAX_EXPORT_BYTES) throw new Error('فایل خروجی بیش از اندازه بزرگ است.')
      const path = await call('export', { fileName, base64: toBase64(bytes) })
      if (typeof path !== 'string') throw new Error('معلوم نشد فایل خروجی کجا ذخیره شد.')
      return path
    },
  }
}
